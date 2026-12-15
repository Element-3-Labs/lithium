//! Media: songs streamed (the original file, or converted with FFmpeg), downloads, cover art and
//! lyrics.

use axum::http::{header, request::Parts};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use super::{Fail, NOT_ALLOWED, Params, Reply};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::music_api::{self, Bind, SongRow, convert, fetch};

/// `stream` and `download` (`download`: always the original, with the person's download right).
pub(crate) async fn stream(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
    parts: Parts,
    download: bool,
) -> Result<Response, Fail> {
    crate::parental::may_play_now(&user.user)?;
    let song = music_api::one_song(state, user, params.id("id")?).await?;
    let Some(path) = song.path.as_deref() else {
        return Err(Fail::not_found());
    };
    if download && !convert::may_download(state, user, &song).await? {
        return Err(Fail::new(NOT_ALLOWED, "Downloads aren't allowed"));
    }
    let max_kbps = params.int("maxBitRate")?.unwrap_or(0);
    let conversion = (!download)
        .then(|| {
            convert::conversion(
                params.get("format"),
                max_kbps,
                &music_api::suffix(path),
                song.codec.as_deref(),
                song.bitrate,
            )
        })
        .flatten();
    let Some((target, kbps)) = conversion else {
        // Named after the Subsonic app (`c`).
        return Ok(convert::original(state, user, &song, parts, params.get("c"), download).await?);
    };
    let who = (user.user.id, params.get("c"));
    Ok(convert::convert_song(
        state,
        &song,
        who,
        path,
        target,
        kbps,
        params.int("timeOffset")?,
    )
    .await?)
}

/// The picture of an item (`id`), resized to `size`. Music with only a drawn cover has none.
pub(crate) async fn cover_art(
    state: &AppState,
    user: &CurrentUser,
    params: &Params,
) -> Result<Response, Fail> {
    let id = params.id("id")?;
    crate::api::items::visible_item(state, user, id).await?;
    let size = params
        .int("size")?
        .filter(|s| *s > 0)
        .map(|s| s.min(4096) as u32);
    let (bytes, content_type) = crate::api::items::image_file(state, id, "poster", size, false)
        .await?
        .filter(|(_, content_type)| *content_type != "image/svg+xml")
        .ok_or_else(Fail::not_found)?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "private, max-age=604800"),
        ],
        bytes,
    )
        .into_response())
}

/// The song's lyrics: beside it, in its tags, or kept by the server (as Lithium shows them).
async fn read_lyrics(
    state: &AppState,
    song: &SongRow,
) -> Result<Option<crate::library::lyrics::Lyrics>, Fail> {
    let Some(path) = song.path.clone() else {
        return Ok(None);
    };
    Ok(crate::api::items::own_lyrics(state, song.id, path).await?)
}

/// OpenSubsonic `songLyrics`: synced lines when timed, else the plain lines.
pub(crate) async fn lyrics_by_song(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let song = music_api::one_song(state, user, params.id("id")?).await?;
    let structured: Vec<Value> = match read_lyrics(state, &song).await? {
        None => Vec::new(),
        Some(lyrics) => {
            let (synced, lines): (bool, Vec<Value>) = match (&lyrics.synced, &lyrics.plain) {
                (Some(synced), _) => (
                    true,
                    synced
                        .iter()
                        .map(|l| json!({ "start": l.at_ms, "value": l.text }))
                        .collect(),
                ),
                (None, Some(plain)) => (
                    false,
                    plain.lines().map(|l| json!({ "value": l })).collect(),
                ),
                (None, None) => (false, Vec::new()),
            };
            vec![json!({
                "displayArtist": song.artist.as_deref().unwrap_or(""),
                "displayTitle": song.title,
                "lang": "und",
                "offset": 0,
                "synced": synced,
                "line": lines,
            })]
        }
    };
    Ok(json!({ "lyricsList": { "structuredLyrics": structured } }))
}

/// `getLyrics`: the plain lyrics of the first song with this title (and artist, when given).
pub(crate) async fn lyrics(state: &AppState, user: &CurrentUser, params: &Params) -> Reply {
    let Some(title) = params.get("title").filter(|t| !t.is_empty()) else {
        return Ok(json!({ "lyrics": {} }));
    };
    let artist = params.get("artist").unwrap_or("");
    let songs: Vec<SongRow> = fetch(
        state,
        &music_api::song_sql(
            user,
            "AND lower(i.title) = lower(?1) AND (?2 = '' OR lower(ar.title) = lower(?2))
             ORDER BY i.id LIMIT 5",
        ),
        vec![Bind::Text(title.to_owned()), Bind::Text(artist.to_owned())],
    )
    .await?;
    for song in &songs {
        if let Some(lyrics) = read_lyrics(state, song).await?
            && let Some(plain) = lyrics.plain
        {
            return Ok(json!({ "lyrics": {
                "artist": song.artist,
                "title": song.title,
                "value": plain,
            } }));
        }
    }
    Ok(json!({ "lyrics": {} }))
}
