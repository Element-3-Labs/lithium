//! Navidrome, imported once: each mapped person's music favorites, ratings, plays and playlists,
//! read over the Subsonic API with the person's own username and password (sealed in
//! `app_connection_users.secret`). Nothing is written to Navidrome.

use anyhow::{Result, anyhow, bail};
use serde_json::Value;

use super::matching::Track;
use super::music::Import;
use super::{Connection, SyncResult, client};
use crate::AppState;
use crate::subsonic::auth::md5_hex;

const PAGE: usize = 500;

/// A Subsonic sign-in.
pub struct Account<'a> {
    pub username: &'a str,
    pub password: &'a str,
}

/// Calls Subsonic `method`, signed in as `account` (none: only to see who answers). Returns
/// `subsonic-response`, failed or not.
async fn call(
    url: &str,
    account: Option<&Account<'_>>,
    method: &str,
    params: &[(&str, &str)],
) -> Result<Value> {
    let mut request = client()
        .get(format!("{url}/rest/{method}"))
        .query(&[("v", "1.16.1"), ("c", "lithium"), ("f", "json")])
        .query(params);
    if let Some(account) = account {
        let salt = format!("{:016x}", rand::random::<u64>());
        let token = md5_hex(&format!("{}{salt}", account.password));
        request = request.query(&[
            ("u", account.username),
            ("t", token.as_str()),
            ("s", salt.as_str()),
        ]);
    }
    let response = request
        .send()
        .await
        .map_err(|e| anyhow!("Navidrome can't be reached at {url}: {e}"))?;
    if !response.status().is_success() {
        bail!("Navidrome answered {}", response.status().as_u16());
    }
    let body: Value = response
        .json()
        .await
        .map_err(|_| anyhow!("{url} isn't a Navidrome or Subsonic server"))?;
    let answer = &body["subsonic-response"];
    if !answer.is_object() {
        bail!("{url} isn't a Navidrome or Subsonic server");
    }
    Ok(answer.clone())
}

/// Like `call`, signed in, failing when Navidrome refuses.
async fn signed(
    url: &str,
    account: &Account<'_>,
    method: &str,
    params: &[(&str, &str)],
) -> Result<Value> {
    let answer = call(url, Some(account), method, params).await?;
    if answer["status"] != "ok" {
        match answer["error"]["code"].as_i64() {
            Some(40 | 41) => bail!(
                "Navidrome refused {}'s username or password",
                account.username
            ),
            _ => bail!(
                "Navidrome: {}",
                answer["error"]["message"].as_str().unwrap_or("failed")
            ),
        }
    }
    Ok(answer)
}

/// The server's name and version (no sign-in: each person has their own).
pub async fn check(connection: &Connection) -> Result<String> {
    let answer = call(&connection.url, None, "ping", &[]).await?;
    let app = match answer["type"].as_str() {
        Some("navidrome") | None => "Navidrome",
        Some(_) => "Subsonic server",
    };
    Ok(format!(
        "{app} {}",
        answer["serverVersion"]
            .as_str()
            .or(answer["version"].as_str())
            .unwrap_or_default()
    )
    .trim()
    .to_owned())
}

/// Checks a person's username and password.
pub async fn verify(url: &str, account: &Account<'_>) -> Result<()> {
    signed(url, account, "ping", &[]).await.map(drop)
}

/// A Subsonic song as a track to find.
fn track(song: &Value) -> Track<'_> {
    Track {
        mbids: song["musicBrainzId"].as_str().into_iter().collect(),
        artists: std::iter::once(&song["displayAlbumArtist"])
            .chain(
                song["albumArtists"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|a| &a["name"]),
            )
            .chain(std::iter::once(&song["artist"]))
            .filter_map(Value::as_str)
            .collect(),
        album: song["album"].as_str().unwrap_or_default(),
        title: song["title"].as_str().unwrap_or_default(),
        file: None,
    }
}

fn list<'a>(answer: &'a Value, path: [&str; 2]) -> &'a [Value] {
    answer[path[0]][path[1]]
        .as_array()
        .map_or(&[], Vec::as_slice)
}

/// Imports every mapped person's music favorites, ratings, plays and playlists.
pub async fn import(state: &AppState, connection: &Connection) -> Result<SyncResult> {
    let people: Vec<(String, i64, Option<String>)> = sqlx::query_as(
        "SELECT external_id, user_id, secret FROM app_connection_users WHERE connection_id = ? AND user_id IS NOT NULL",
    )
    .bind(connection.id)
    .fetch_all(&state.db)
    .await?;
    let url = connection.url.as_str();
    let mut import = Import::new(state, connection.id).await?;
    for (username, user, sealed) in people {
        let password = sealed
            .and_then(|s| state.shares.secrets.open(&s).ok())
            .ok_or_else(|| anyhow!("enter {username}'s Navidrome password again"))?;
        let account = Account {
            username: &username,
            password: &password,
        };

        // Plays and ratings: every song, a page at a time.
        let mut offset = 0;
        loop {
            let page = signed(
                url,
                &account,
                "search3",
                &[
                    ("query", ""),
                    ("artistCount", "0"),
                    ("albumCount", "0"),
                    ("songCount", &PAGE.to_string()),
                    ("songOffset", &offset.to_string()),
                ],
            )
            .await?;
            let songs = list(&page, ["searchResult3", "song"]);
            for song in songs {
                let count = song["playCount"].as_i64().unwrap_or(0);
                let rating = song["userRating"].as_f64().filter(|r| *r > 0.0);
                // Only what the person did: the rest of the library isn't theirs to import.
                if count == 0 && rating.is_none() {
                    continue;
                }
                let Some(item) = import.track(&track(song)) else {
                    continue;
                };
                if let Some(rating) = rating {
                    // Subsonic rates 1 to 5 stars; Lithium 0 to 10.
                    import.rating(user, item, rating * 2.0).await?;
                }
                if count > 0 {
                    import
                        .plays(user, item, count, song["played"].as_str())
                        .await?;
                }
            }
            if songs.len() < PAGE {
                break;
            }
            offset += songs.len();
        }

        let starred = signed(url, &account, "getStarred2", &[]).await?;
        let favorites: Vec<i64> = list(&starred, ["starred2", "song"])
            .iter()
            .filter_map(|song| import.track(&track(song)))
            .collect();
        import.favorites(user, &favorites).await?;

        // Their own playlists (not the ones others share).
        let playlists = signed(url, &account, "getPlaylists", &[]).await?;
        for playlist in list(&playlists, ["playlists", "playlist"]) {
            let (Some(id), Some(name)) = (playlist["id"].as_str(), playlist["name"].as_str())
            else {
                continue;
            };
            if playlist["owner"]
                .as_str()
                .is_some_and(|owner| !owner.eq_ignore_ascii_case(&username))
            {
                continue;
            }
            let entries = signed(url, &account, "getPlaylist", &[("id", id)]).await?;
            let items = list(&entries, ["playlist", "entry"])
                .iter()
                .filter_map(|song| import.track(&track(song)))
                .collect();
            import
                .playlist(user, id, name, "From Navidrome", items)
                .await?;
        }
    }
    Ok(import.result)
}
