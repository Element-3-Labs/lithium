//! Last.fm: a person approves Lithium on last.fm (a token, then a session key); plays,
//! "now playing" and loves are signed calls; their history is read with the API key.

use anyhow::{Context, Result};
use serde_json::Value;
use sqlx::SqlitePool;

use super::{Listen, Track};
use crate::metadata::Http;

/// The server's own Last.fm API account (admins, under Advanced); builds carry Lithium's.
pub const SETTING_KEY: &str = "lastfm_api_key";
pub const SETTING_SECRET: &str = "lastfm_api_secret";

/// Last.fm's "token not approved yet" error.
const NOT_APPROVED: i64 = 14;

pub struct Keys {
    pub key: String,
    pub secret: String,
}

/// The API key and secret: the admin's, else the environment's, else the build's.
pub async fn keys(db: &SqlitePool) -> Result<Option<Keys>> {
    let pick = async |setting: &str, env: &str, built: Option<&str>| -> Result<Option<String>> {
        Ok(crate::metadata::setting(db, setting)
            .await?
            .or_else(|| std::env::var(env).ok())
            .or(built.map(str::to_owned))
            .filter(|v| !v.trim().is_empty()))
    };
    let key = pick(
        SETTING_KEY,
        "LITHIUM_LASTFM_KEY",
        option_env!("LITHIUM_LASTFM_KEY"),
    )
    .await?;
    let secret = pick(
        SETTING_SECRET,
        "LITHIUM_LASTFM_SECRET",
        option_env!("LITHIUM_LASTFM_SECRET"),
    )
    .await?;
    Ok(key.zip(secret).map(|(key, secret)| Keys { key, secret }))
}

/// Last.fm's own error.
#[derive(Debug)]
pub struct Refused {
    pub code: i64,
    pub message: String,
}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Last.fm refused: {} (error {})", self.message, self.code)
    }
}

impl std::error::Error for Refused {}

/// `api_sig`: md5 of the parameters sorted by name, each name then value, then the secret.
fn signature(params: &[(&str, String)], secret: &str) -> String {
    let mut sorted: Vec<_> = params.iter().collect();
    sorted.sort_by_key(|(name, _)| *name);
    let base: String = sorted.iter().map(|(n, v)| format!("{n}{v}")).collect();
    crate::subsonic::auth::md5_hex(&format!("{base}{secret}"))
}

/// Calls `method`: signed (`session` and writes, posted) or with the key alone (reads).
async fn call(
    http: &Http,
    keys: &Keys,
    method: &str,
    mut params: Vec<(&str, String)>,
    signed: bool,
    post: bool,
) -> Result<Value> {
    params.push(("method", method.to_owned()));
    params.push(("api_key", keys.key.clone()));
    if signed {
        let sig = signature(&params, &keys.secret);
        params.push(("api_sig", sig));
    }
    params.push(("format", "json".to_owned()));
    let url = &http.urls.lastfm_api;
    let request = if post {
        http.client.post(url).form(&params)
    } else {
        http.client.get(url).query(&params)
    };
    let response = request.send().await?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if let Some(code) = body["error"].as_i64() {
        return Err(Refused {
            code,
            message: body["message"].as_str().unwrap_or("no details").to_owned(),
        }
        .into());
    }
    anyhow::ensure!(status.is_success(), "Last.fm answered {status}");
    Ok(body)
}

/// A request token, to approve on last.fm.
pub async fn token(http: &Http, keys: &Keys) -> Result<String> {
    let body = call(http, keys, "auth.getToken", vec![], true, false).await?;
    body["token"]
        .as_str()
        .map(str::to_owned)
        .context("unexpected answer from Last.fm")
}

/// The page where the person approves `token`.
pub fn approve_url(http: &Http, keys: &Keys, token: &str) -> Result<String> {
    let url = reqwest::Url::parse_with_params(
        &http.urls.lastfm_auth,
        [("api_key", keys.key.as_str()), ("token", token)],
    )?;
    Ok(url.into())
}

/// The account name and session key of an approved token; `None` while not approved yet.
pub async fn session(http: &Http, keys: &Keys, token: &str) -> Result<Option<(String, String)>> {
    let params = vec![("token", token.to_owned())];
    match call(http, keys, "auth.getSession", params, true, false).await {
        Ok(body) => {
            let session = &body["session"];
            let name = session["name"]
                .as_str()
                .context("unexpected answer from Last.fm")?;
            let key = session["key"]
                .as_str()
                .context("unexpected answer from Last.fm")?;
            Ok(Some((name.to_owned(), key.to_owned())))
        }
        Err(e)
            if e.downcast_ref::<Refused>()
                .is_some_and(|r| r.code == NOT_APPROVED) =>
        {
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

fn track_params(session: &str, track: &Track) -> Vec<(&'static str, String)> {
    let mut params = vec![
        ("sk", session.to_owned()),
        ("artist", track.artist.clone()),
        ("track", track.title.clone()),
    ];
    if let Some(album) = &track.album {
        params.push(("album", album.clone()));
    }
    if let Some(mbid) = &track.mbid {
        params.push(("mbid", mbid.clone()));
    }
    if let Some(duration) = track.duration.filter(|d| *d > 0.0) {
        params.push(("duration", (duration.round() as i64).to_string()));
    }
    params
}

pub async fn now_playing(http: &Http, keys: &Keys, session: &str, track: &Track) -> Result<()> {
    let params = track_params(session, track);
    call(http, keys, "track.updateNowPlaying", params, true, true)
        .await
        .map(|_| ())
}

/// A play of `track` at `at` (unix time).
pub async fn scrobble(
    http: &Http,
    keys: &Keys,
    session: &str,
    track: &Track,
    at: i64,
) -> Result<()> {
    let mut params = track_params(session, track);
    params.push(("timestamp", at.to_string()));
    call(http, keys, "track.scrobble", params, true, true)
        .await
        .map(|_| ())
}

/// Loves (`on`) or unloves `track`.
pub async fn love(http: &Http, keys: &Keys, session: &str, track: &Track, on: bool) -> Result<()> {
    let params = vec![
        ("sk", session.to_owned()),
        ("artist", track.artist.clone()),
        ("track", track.title.clone()),
    ];
    let method = if on { "track.love" } else { "track.unlove" };
    call(http, keys, method, params, true, true)
        .await
        .map(|_| ())
}

/// Page `page` of `user`'s plays, and how many pages there are.
pub async fn recent(http: &Http, keys: &Keys, user: &str, page: i64) -> Result<(Vec<Listen>, i64)> {
    let params = vec![
        ("user", user.to_owned()),
        ("limit", "200".to_owned()),
        ("page", page.to_string()),
    ];
    let body = call(http, keys, "user.getRecentTracks", params, false, false).await?;
    Ok(listens(&body["recenttracks"], |t| &t["artist"]["#text"]))
}

/// Page `page` of `user`'s loved tracks, and how many pages there are.
pub async fn loved(http: &Http, keys: &Keys, user: &str, page: i64) -> Result<(Vec<Listen>, i64)> {
    let params = vec![
        ("user", user.to_owned()),
        ("limit", "500".to_owned()),
        ("page", page.to_string()),
    ];
    let body = call(http, keys, "user.getLovedTracks", params, false, false).await?;
    Ok(listens(&body["lovedtracks"], |t| &t["artist"]["name"]))
}

/// The tracks of a history page (one track comes as an object, not a list) with a time (the
/// one playing now has none), and the page count.
fn listens(page: &Value, artist: impl Fn(&Value) -> &Value) -> (Vec<Listen>, i64) {
    let tracks = match &page["track"] {
        Value::Array(tracks) => tracks.iter().collect(),
        Value::Object(_) => vec![&page["track"]],
        _ => vec![],
    };
    let number = |v: &Value| v.as_i64().or_else(|| v.as_str()?.parse().ok());
    let listens = tracks
        .into_iter()
        .filter_map(|t| {
            Some(Listen {
                at: number(&t["date"]["uts"])?,
                artist: artist(t).as_str()?.to_owned(),
                title: t["name"].as_str()?.to_owned(),
                mbid: t["mbid"]
                    .as_str()
                    .filter(|m| !m.is_empty())
                    .map(str::to_owned),
            })
        })
        .collect();
    (listens, number(&page["@attr"]["totalPages"]).unwrap_or(1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn signatures_sort_parameters_and_end_with_the_secret() {
        let params = [("token", "t".to_owned()), ("api_key", "k".to_owned())];
        assert_eq!(
            signature(&params, "s"),
            crate::subsonic::auth::md5_hex("api_keyktokents")
        );
    }

    #[test]
    fn history_pages_skip_what_is_playing_now() {
        let page = json!({
            "track": [
                { "name": "Now", "artist": { "#text": "A" }, "@attr": { "nowplaying": "true" } },
                { "name": "Played", "artist": { "#text": "A" }, "mbid": "", "date": { "uts": "1700000000" } }
            ],
            "@attr": { "totalPages": "3" }
        });
        let (found, pages) = listens(&page, |t| &t["artist"]["#text"]);
        assert_eq!(pages, 3);
        assert_eq!(
            found,
            vec![Listen {
                at: 1700000000,
                artist: "A".into(),
                title: "Played".into(),
                mbid: None
            }]
        );
        let one = json!({ "track": { "name": "Only", "artist": { "name": "B" }, "date": { "uts": "5" } } });
        assert_eq!(listens(&one, |t| &t["artist"]["name"]).0.len(), 1);
    }
}
