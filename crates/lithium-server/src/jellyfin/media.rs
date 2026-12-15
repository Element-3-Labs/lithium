//! Media: tracks streamed (the original file with ranges, or converted by FFmpeg when the app
//! can't play it), downloads, covers and lyrics.

use axum::http::{Method, header, request::Parts};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use super::items::{Ctx, image_tag};
use super::{Call, Kind, Query, id_of, ticks};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiError;
use crate::music_api::{self, SongRow, convert, picture};
use crate::share::secrets::same;

/// The conversion format FFmpeg makes for a Jellyfin codec or container name.
fn format(name: &str) -> Option<&'static str> {
    match name.to_ascii_lowercase().as_str() {
        "mp3" => Some("mp3"),
        "opus" | "ogg" | "oga" | "webm" | "webma" | "vorbis" => Some("opus"),
        "aac" | "m4a" | "mp4" | "ts" | "adts" => Some("aac"),
        _ => None,
    }
}

/// Whether one of `containers` (Jellyfin's `container` or `container|codec`) takes the file.
fn accepted(containers: &[&str], suffix: &str, codec: Option<&str>) -> bool {
    let same_container = |c: &str| c == suffix || (c == "ogg" && suffix == "oga");
    containers.iter().any(|entry| {
        let mut parts = entry.split('|');
        let container = parts.next().unwrap_or("").to_ascii_lowercase();
        let codecs: Vec<String> = parts.map(str::to_ascii_lowercase).collect();
        same_container(&container)
            && (codecs.is_empty() || codec.is_none_or(|c| codecs.iter().any(|w| w == c)))
    })
}

/// The format `universal` converts to, or none for the original: the original when the app
/// takes its container (none named: any) within its bitrate.
fn universal_format(
    q: &Query,
    suffix: &str,
    codec: Option<&str>,
    file_bps: Option<i64>,
) -> Result<Option<&'static str>, ApiError> {
    let containers = q.list("Container");
    let max = q.int("MaxStreamingBitrate")?.filter(|m| *m > 0);
    let within = max.is_none_or(|max| file_bps.is_none_or(|bps| bps <= max));
    if within && (containers.is_empty() || accepted(&containers, suffix, codec)) {
        return Ok(None);
    }
    let wanted = q
        .list("AudioCodec")
        .into_iter()
        .chain(q.get("TranscodingContainer"))
        .find_map(format);
    Ok(Some(wanted.unwrap_or("mp3")))
}

/// Bitrate asked, in kbit/s (`MaxStreamingBitrate` or `AudioBitRate`, in bit/s); 0: none.
fn max_kbps(q: &Query) -> Result<i64, ApiError> {
    let bps = match q.int("MaxStreamingBitrate")? {
        Some(bps) => Some(bps),
        None => q.int("AudioBitRate")?,
    };
    Ok(bps.filter(|b| *b > 0).map_or(0, |b| (b / 1000).max(1)))
}

/// Media calls (they answer files, not JSON); `None` for the others.
pub(super) async fn route(
    state: &AppState,
    user: &CurrentUser,
    call: &Call,
    parts: Parts,
) -> Option<Result<Response, ApiError>> {
    if !matches!(call.method, Method::GET | Method::HEAD) {
        return None;
    }
    let path: Vec<&str> = call.path.iter().map(String::as_str).collect();
    let q = &call.query;
    Some(match path.as_slice() {
        ["audio", id, "universal"] => play(state, user, id, q, parts, true).await,
        ["audio", id, stream] if *stream == "stream" || stream.starts_with("stream.") => {
            play(state, user, id, q, parts, false).await
        }
        ["items", id, "download"] => file(state, user, id, parts, true).await,
        ["items", id, "file"] => file(state, user, id, parts, false).await,
        _ => return None,
    })
}

async fn song(state: &AppState, user: &CurrentUser, id: &str) -> Result<SongRow, ApiError> {
    music_api::one_song(state, user, id_of(id, Kind::Item)?).await
}

/// `/Audio/{id}/universal` (`universal`) and `/Audio/{id}/stream[.ext]`.
async fn play(
    state: &AppState,
    user: &CurrentUser,
    id: &str,
    q: &Query,
    parts: Parts,
    universal: bool,
) -> Result<Response, ApiError> {
    crate::parental::may_play_now(&user.user)?;
    let song = song(state, user, id).await?;
    let path = song.path.clone().ok_or(ApiError::NotFound)?;
    let suffix = music_api::suffix(&path);
    let codec = song.codec.as_deref();
    let client = super::auth::client(&parts.headers);
    let asked = if universal {
        universal_format(q, &suffix, codec, song.bitrate)?
    } else if q.flag("static") {
        None
    } else {
        let ext = parts
            .uri
            .path()
            .rsplit_once("stream.")
            .map(|(_, ext)| ext.to_owned());
        q.list("AudioCodec")
            .into_iter()
            .chain(q.get("Container"))
            .chain(ext.as_deref())
            .find_map(format)
    };
    let conversion = match asked {
        None if universal || q.flag("static") => None,
        _ => convert::conversion(asked, max_kbps(q)?, &suffix, codec, song.bitrate),
    };
    let Some((target, kbps)) = conversion else {
        return convert::original(state, user, &song, parts, client.as_deref(), false).await;
    };
    if parts.method == Method::HEAD {
        return Ok(([(header::CONTENT_TYPE, target.content_type())], ()).into_response());
    }
    let offset = q.int("StartTimeTicks")?.map(|t| t / 10_000_000);
    convert::convert_song(
        state,
        &song,
        (user.user.id, client.as_deref()),
        &path,
        target,
        kbps,
        offset,
    )
    .await
}

/// `/Items/{id}/Download` (`download`: with the person's download right) and `/Items/{id}/File`.
async fn file(
    state: &AppState,
    user: &CurrentUser,
    id: &str,
    parts: Parts,
    download: bool,
) -> Result<Response, ApiError> {
    crate::parental::may_play_now(&user.user)?;
    let song = song(state, user, id).await?;
    if download && !convert::may_download(state, user, &song).await? {
        return Err(ApiError::Forbidden);
    }
    let client = super::auth::client(&parts.headers);
    convert::original(state, user, &song, parts, client.as_deref(), download).await
}

/// The item of a cover call (`/Items/{id}/Images/Primary[/{index}]`).
pub(super) fn image_path(call: &Call) -> Option<&str> {
    if !matches!(call.method, Method::GET | Method::HEAD) {
        return None;
    }
    match call.path.as_slice() {
        [items, id, images, primary, rest @ ..]
            if items == "items"
                && images == "images"
                && primary == "primary"
                && rest.len() <= 1 =>
        {
            Some(id)
        }
        _ => None,
    }
}

/// An item's cover: its own picture, its album's for a track, its newest album's for an artist
/// without one. The signed-in person must see the item; without a token, the call must carry
/// the item's image tag (`tag`), which only its JSON gives.
pub(super) async fn image(
    state: &AppState,
    user: Option<&CurrentUser>,
    id: &str,
    q: &Query,
) -> Result<Response, ApiError> {
    let id = id_of(id, Kind::Item)?;
    match user {
        Some(user) => music_api::visible_music(state, user, &[id]).await?,
        None => {
            let given = q.get("tag").ok_or(ApiError::Unauthorized)?;
            if !image_tag(state, id).is_some_and(|tag| same(given, &tag)) {
                return Err(ApiError::Unauthorized);
            }
        }
    }
    let cover: Option<i64> = sqlx::query_scalar::<_, Option<i64>>(sqlx::AssertSqlSafe(format!(
        "SELECT CASE i.kind
           WHEN 'track' THEN (SELECT al.id FROM items al WHERE al.id = i.parent_id AND {})
           WHEN 'album' THEN CASE WHEN {} THEN i.id END
           WHEN 'artist' THEN coalesce(CASE WHEN {} THEN i.id END,
             (SELECT a.id FROM items a WHERE a.parent_id = i.id AND {}
              ORDER BY coalesce(a.air_date, a.year || '') DESC, a.id DESC LIMIT 1))
         END FROM items i WHERE i.id = ?",
        picture("al"),
        picture("i"),
        picture("i"),
        picture("a"),
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .flatten();
    let cover = cover.ok_or(ApiError::NotFound)?;
    let mut width = None;
    for key in [
        "maxWidth",
        "width",
        "fillWidth",
        "maxHeight",
        "height",
        "fillHeight",
    ] {
        if let Some(size) = q.int(key)?.filter(|s| *s > 0) {
            width = Some(width.unwrap_or(0).max(size.min(4096) as u32));
        }
    }
    let (bytes, content_type) = crate::api::items::image_file(state, cover, "poster", width, false)
        .await?
        .filter(|(_, content_type)| *content_type != "image/svg+xml")
        .ok_or(ApiError::NotFound)?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "private, max-age=604800"),
        ],
        bytes,
    )
        .into_response())
}

/// `/Audio/{id}/Lyrics` (Jellyfin 10.9+): timed lines when synced, else the plain lines; 404
/// when the track has none.
pub(super) async fn lyrics(c: &Ctx<'_>, id: &str) -> Result<Value, ApiError> {
    let song = song(c.state, c.user, id).await?;
    let path = song.path.clone().ok_or(ApiError::NotFound)?;
    let lyrics = crate::api::items::own_lyrics(c.state, song.id, path)
        .await?
        .ok_or(ApiError::NotFound)?;
    let (synced, lines): (bool, Vec<Value>) = match (&lyrics.synced, &lyrics.plain) {
        (Some(synced), _) => (
            true,
            synced
                .iter()
                .map(|l| json!({ "Text": l.text, "Start": ticks(l.at_ms as f64 / 1000.0) }))
                .collect(),
        ),
        (None, Some(plain)) => (false, plain.lines().map(|l| json!({ "Text": l })).collect()),
        (None, None) => return Err(ApiError::NotFound),
    };
    Ok(json!({
        "Metadata": { "Artist": song.artist, "Album": song.album, "Title": song.title, "IsSynced": synced },
        "Lyrics": lines,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(text: &str) -> Query {
        Query(crate::subsonic::parse_form(text))
    }

    /// Finamp's list.
    const FINAMP: &str =
        "Container=opus,webm|opus,mp3,aac,m4a|aac,m4b|aac,flac,webma,webm|webma,wav,ogg";

    #[test]
    fn the_original_when_the_app_takes_it() {
        let f =
            |q: &str, suffix, codec, bps| universal_format(&query(q), suffix, codec, bps).unwrap();
        assert_eq!(f(FINAMP, "flac", Some("flac"), Some(900_000)), None);
        assert_eq!(f(FINAMP, "m4a", Some("aac"), Some(256_000)), None);
        // ALAC in M4A isn't in the list: converted, to the codec asked.
        assert_eq!(
            f(
                &format!("{FINAMP}&AudioCodec=aac&TranscodingContainer=ts"),
                "m4a",
                Some("alac"),
                None
            ),
            Some("aac")
        );
        // Only MP3 taken: a FLAC is converted, to MP3 by default.
        assert_eq!(f("Container=mp3", "flac", Some("flac"), None), Some("mp3"));
        // Over the bitrate: converted even when the container fits.
        assert_eq!(
            f(
                &format!("{FINAMP}&MaxStreamingBitrate=320000&TranscodingContainer=opus"),
                "flac",
                Some("flac"),
                Some(900_000)
            ),
            Some("opus")
        );
        // Nothing said: the original.
        assert_eq!(f("", "wma", None, None), None);
        assert_eq!(max_kbps(&query("MaxStreamingBitrate=128000")).unwrap(), 128);
        assert_eq!(max_kbps(&query("")).unwrap(), 0);
        assert!(accepted(&["ogg|vorbis"], "oga", Some("vorbis")));
        assert!(!accepted(&["ogg|opus"], "oga", Some("vorbis")));
    }
}
