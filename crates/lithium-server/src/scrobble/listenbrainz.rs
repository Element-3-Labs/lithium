//! ListenBrainz with a person's user token: check it, submit listens, read their history.

use anyhow::{Context, Result, bail};
use serde_json::{Value, json};

use super::{Listen, Track};
use crate::metadata::Http;

fn url(http: &Http, path: &[&str]) -> Result<reqwest::Url> {
    let mut url = reqwest::Url::parse(&http.urls.listenbrainz_api)?;
    url.path_segments_mut()
        .map_err(|()| anyhow::anyhow!("bad ListenBrainz address"))?
        .pop_if_empty()
        .extend(path);
    Ok(url)
}

fn token(request: reqwest::RequestBuilder, token: &str) -> reqwest::RequestBuilder {
    request.header(reqwest::header::AUTHORIZATION, format!("Token {token}"))
}

/// Fails with ListenBrainz's own message on an error status.
async fn checked(response: reqwest::Response) -> Result<Value> {
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        let message = body["error"].as_str().unwrap_or("no details");
        bail!("ListenBrainz answered {status}: {message}");
    }
    Ok(body)
}

/// The account name of a valid token; `None` when ListenBrainz refuses it.
pub async fn validate(http: &Http, user_token: &str) -> Result<Option<String>> {
    let response = token(
        http.client.get(url(http, &["1", "validate-token"])?),
        user_token,
    )
    .send()
    .await?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Ok(None);
    }
    let body = checked(response).await?;
    Ok(body["user_name"]
        .as_str()
        .filter(|_| body["valid"].as_bool() == Some(true))
        .map(str::to_owned))
}

/// Submits a listen of `track` at `at` (unix time), or "now playing" without a time.
pub async fn submit(http: &Http, user_token: &str, track: &Track, at: Option<i64>) -> Result<()> {
    let mut info = json!({
        "media_player": "Lithium",
        "submission_client": "Lithium",
        "submission_client_version": crate::VERSION,
    });
    if let Some(mbid) = &track.mbid {
        info["recording_mbid"] = json!(mbid);
    }
    if let Some(duration) = track.duration.filter(|d| *d > 0.0) {
        info["duration_ms"] = json!((duration * 1000.0) as i64);
    }
    let mut metadata = json!({
        "artist_name": track.artist,
        "track_name": track.title,
        "additional_info": info,
    });
    if let Some(album) = &track.album {
        metadata["release_name"] = json!(album);
    }
    let mut listen = json!({ "track_metadata": metadata });
    if let Some(at) = at {
        listen["listened_at"] = json!(at);
    }
    let kind = if at.is_some() {
        "single"
    } else {
        "playing_now"
    };
    let response = token(
        http.client.post(url(http, &["1", "submit-listens"])?),
        user_token,
    )
    .json(&json!({ "listen_type": kind, "payload": [listen] }))
    .send()
    .await?;
    checked(response).await.map(|_| ())
}

/// One page of the person's listens, newest first, from before `before` (unix time).
pub async fn listens(
    http: &Http,
    user_token: &str,
    name: &str,
    before: Option<i64>,
) -> Result<Vec<Listen>> {
    let mut request = token(
        http.client.get(url(http, &["1", "user", name, "listens"])?),
        user_token,
    )
    .query(&[("count", "1000")]);
    if let Some(before) = before {
        request = request.query(&[("max_ts", before)]);
    }
    let body = checked(request.send().await?).await?;
    let listens = body["payload"]["listens"]
        .as_array()
        .context("unexpected answer from ListenBrainz")?;
    Ok(listens.iter().filter_map(parse_listen).collect())
}

fn parse_listen(listen: &Value) -> Option<Listen> {
    let metadata = &listen["track_metadata"];
    let mbid = metadata["mbid_mapping"]["recording_mbid"]
        .as_str()
        .or(metadata["additional_info"]["recording_mbid"].as_str())
        .filter(|m| !m.is_empty())
        .map(str::to_owned);
    Some(Listen {
        at: listen["listened_at"].as_i64()?,
        artist: metadata["artist_name"].as_str()?.to_owned(),
        title: metadata["track_name"].as_str()?.to_owned(),
        mbid,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn listens_take_the_mapped_recording_first() {
        let listen = json!({
            "listened_at": 1700000000,
            "track_metadata": {
                "artist_name": "Air", "track_name": "La femme d'argent",
                "additional_info": { "recording_mbid": "given" },
                "mbid_mapping": { "recording_mbid": "mapped" }
            }
        });
        assert_eq!(
            parse_listen(&listen),
            Some(Listen {
                at: 1700000000,
                artist: "Air".into(),
                title: "La femme d'argent".into(),
                mbid: Some("mapped".into()),
            })
        );
        assert_eq!(parse_listen(&json!({ "track_metadata": {} })), None);
    }
}
