//! Jellyfin, imported once: each mapped person's music favorites, ratings, plays and playlists.
//! Read with the server's API key, which can read every user; nothing is written to Jellyfin.

use anyhow::{Result, anyhow, bail};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::Value;

use super::matching::Track;
use super::music::Import;
use super::{Connection, SyncResult, client};
use crate::AppState;

const PAGE: usize = 500;

/// What an id in a path is escaped by: all but the URL-safe characters (Jellyfin's ids are hex).
const ID: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

async fn get(connection: &Connection, path: &str) -> Result<Value> {
    let response = client()
        .get(format!("{}{path}", connection.url))
        .header(
            "Authorization",
            format!(
                "MediaBrowser Client=\"Lithium\", Device=\"Lithium\", DeviceId=\"lithium\", Version=\"{}\", Token=\"{}\"",
                crate::VERSION,
                connection.secret
            ),
        )
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| anyhow!("Jellyfin can't be reached at {}: {e}", connection.url))?;
    match response.status().as_u16() {
        200..=299 => Ok(response
            .json()
            .await
            .map_err(|e| anyhow!("Jellyfin's answer isn't what Lithium expects: {e}"))?),
        401 | 403 => bail!("Jellyfin refused the API key"),
        status => bail!("Jellyfin answered {status}"),
    }
}

/// Every page of a listing (`Items`); `path` has a query already.
async fn all(connection: &Connection, path: &str) -> Result<Vec<Value>> {
    let mut items = Vec::new();
    loop {
        let page = get(
            connection,
            &format!("{path}&StartIndex={}&Limit={PAGE}", items.len()),
        )
        .await?;
        let page = page["Items"].as_array().cloned().unwrap_or_default();
        let done = page.len() < PAGE;
        items.extend(page);
        if done {
            return Ok(items);
        }
    }
}

/// The server's name and version: checks the key.
pub async fn check(connection: &Connection) -> Result<String> {
    let info = get(connection, "/System/Info").await?;
    Ok(format!(
        "Jellyfin {} · {}",
        info["Version"].as_str().unwrap_or_default(),
        info["ServerName"].as_str().unwrap_or("server")
    ))
}

/// Refreshes the connection's people (Jellyfin's users).
pub async fn refresh_people(state: &AppState, connection: &Connection) -> Result<()> {
    let users = get(connection, "/Users").await?;
    for user in users.as_array().into_iter().flatten() {
        if let (Some(id), Some(name)) = (user["Id"].as_str(), user["Name"].as_str()) {
            super::add_person(state, connection.id, id, name).await?;
        }
    }
    Ok(())
}

/// A Jellyfin audio item as a track to find.
fn track(item: &Value) -> Track<'_> {
    let ids = &item["ProviderIds"];
    Track {
        mbids: [&ids["MusicBrainzRecording"], &ids["MusicBrainzTrack"]]
            .into_iter()
            .filter_map(Value::as_str)
            .collect(),
        artists: std::iter::once(&item["AlbumArtist"])
            .chain(item["Artists"].as_array().into_iter().flatten())
            .filter_map(Value::as_str)
            .collect(),
        album: item["Album"].as_str().unwrap_or_default(),
        title: item["Name"].as_str().unwrap_or_default(),
        file: None,
    }
}

/// Imports every mapped person's music favorites, ratings, plays and playlists.
pub async fn import(state: &AppState, connection: &Connection) -> Result<SyncResult> {
    refresh_people(state, connection).await?;
    let mapped: Vec<(String, i64)> = sqlx::query_as(
        "SELECT external_id, user_id FROM app_connection_users WHERE connection_id = ? AND user_id IS NOT NULL",
    )
    .bind(connection.id)
    .fetch_all(&state.db)
    .await?;
    let mut import = Import::new(state, connection.id).await?;
    for (person, user) in mapped {
        let person = utf8_percent_encode(&person, ID).to_string();
        let mut favorites = Vec::new();
        let songs = all(
            connection,
            &format!(
                "/Users/{person}/Items?IncludeItemTypes=Audio&Recursive=true&Fields=ProviderIds"
            ),
        )
        .await?;
        for song in &songs {
            let data = &song["UserData"];
            let favorite = data["IsFavorite"].as_bool().unwrap_or(false);
            let count = data["PlayCount"].as_i64().unwrap_or(0);
            let played = count > 0 || data["Played"].as_bool().unwrap_or(false);
            let rating = data["Rating"].as_f64();
            // Only what the person did: the rest of the library isn't theirs to import.
            if !favorite && !played && rating.is_none() {
                continue;
            }
            let Some(item) = import.track(&track(song)) else {
                continue;
            };
            if favorite {
                favorites.push(item);
            }
            if let Some(rating) = rating {
                import.rating(user, item, rating).await?;
            }
            if played {
                import
                    .plays(user, item, count, data["LastPlayedDate"].as_str())
                    .await?;
            }
        }
        import.favorites(user, &favorites).await?;
        let lists = all(
            connection,
            &format!("/Users/{person}/Items?IncludeItemTypes=Playlist&Recursive=true"),
        )
        .await?;
        for list in &lists {
            let (Some(id), Some(name)) = (list["Id"].as_str(), list["Name"].as_str()) else {
                continue;
            };
            if list["MediaType"].as_str().is_some_and(|m| m != "Audio") {
                continue;
            }
            let entries = all(
                connection,
                &format!(
                    "/Playlists/{}/Items?UserId={person}&Fields=ProviderIds",
                    utf8_percent_encode(id, ID)
                ),
            )
            .await?;
            let items = entries
                .iter()
                .filter_map(|e| import.track(&track(e)))
                .collect();
            import
                .playlist(user, id, name, "From Jellyfin", items)
                .await?;
        }
    }
    Ok(import.result)
}
