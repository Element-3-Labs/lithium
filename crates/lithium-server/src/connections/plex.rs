//! Plex: each mapped Plex Home person's watch state, history, playlists and ratings, and the
//! libraries' collections. Read with each person's own token; nothing is written to Plex.

use std::collections::{HashMap, HashSet};

use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use super::{Connection, SyncResult, client};
use crate::AppState;

const PLEX_TV: &str = "https://plex.tv";
const PAGE: usize = 500;

fn yes() -> bool {
    true
}

/// What a Plex connection syncs.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Options {
    #[serde(default = "yes")]
    pub watched: bool,
    #[serde(default = "yes")]
    pub history: bool,
    #[serde(default = "yes")]
    pub playlists: bool,
    #[serde(default = "yes")]
    pub ratings: bool,
    /// Plex library keys to read; all when absent.
    pub sections: Option<Vec<String>>,
    /// The Plex playlists and collections to copy (their keys); all when absent. A new connection
    /// starts with none, so the person chooses before anything comes over.
    pub playlist_keys: Option<Vec<String>>,
    /// The server's Plex id (to find each person's token for it).
    pub server_id: Option<String>,
    /// This Lithium's id at Plex (sign-in and tokens).
    pub client_id: Option<String>,
    /// plex.tv's address (tests point it at a stub).
    pub plex_tv: Option<String>,
}

impl Default for Options {
    fn default() -> Self {
        serde_json::from_value(Value::Object(Default::default())).expect("defaults")
    }
}

impl Options {
    pub fn of(connection: &Connection) -> Self {
        serde_json::from_value(connection.options.clone()).unwrap_or_default()
    }
    fn plex_tv(&self) -> &str {
        self.plex_tv.as_deref().unwrap_or(PLEX_TV)
    }
    /// Whether Plex playlist or collection `key` is copied.
    fn copies(&self, key: &str) -> bool {
        self.playlist_keys
            .as_ref()
            .is_none_or(|keys| keys.iter().any(|k| k == key))
    }
}

/// A request to Plex (plex.tv or a server) with a token, answering JSON.
async fn get(url: &str, token: &str, client_id: &str) -> Result<Value> {
    let response = client()
        .get(url)
        .header("X-Plex-Token", token)
        .header("X-Plex-Client-Identifier", client_id)
        .header("X-Plex-Product", "Lithium")
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| anyhow!("Plex can't be reached: {e}"))?;
    match response.status().as_u16() {
        200..=299 => Ok(response
            .json()
            .await
            .map_err(|e| anyhow!("Plex's answer isn't what Lithium expects: {e}"))?),
        401 | 403 => bail!("Plex refused the token: sign in with Plex again"),
        status => bail!("Plex answered {status}"),
    }
}

async fn post(url: &str, token: Option<&str>, client_id: &str) -> Result<Value> {
    let mut request = client()
        .post(url)
        .header("X-Plex-Client-Identifier", client_id)
        .header("X-Plex-Product", "Lithium")
        .header("Accept", "application/json");
    if let Some(token) = token {
        request = request.header("X-Plex-Token", token);
    }
    let response = request
        .send()
        .await
        .map_err(|e| anyhow!("Plex can't be reached: {e}"))?;
    if !response.status().is_success() {
        bail!("Plex answered {}", response.status().as_u16());
    }
    Ok(response.json().await?)
}

/// `MediaContainer.<field>` as a list.
fn list(answer: &Value, field: &str) -> Vec<Value> {
    answer["MediaContainer"][field]
        .as_array()
        .cloned()
        .unwrap_or_default()
}

/// Every page of a server listing (`Metadata`).
async fn all(base: &str, path: &str, token: &str, client_id: &str) -> Result<Vec<Value>> {
    let mut items = Vec::new();
    let join = if path.contains('?') { '&' } else { '?' };
    loop {
        let url = format!(
            "{base}{path}{join}X-Plex-Container-Start={}&X-Plex-Container-Size={PAGE}",
            items.len()
        );
        let page = list(&get(&url, token, client_id).await?, "Metadata");
        let done = page.len() < PAGE;
        items.extend(page);
        if done {
            return Ok(items);
        }
    }
}

/// The signed-in account's name: checks the token.
pub async fn check(connection: &Connection) -> Result<String> {
    let options = Options::of(connection);
    let id = options
        .client_id
        .clone()
        .unwrap_or_else(|| "lithium".into());
    let user = get(
        &format!("{}/api/v2/user", options.plex_tv()),
        &connection.secret,
        &id,
    )
    .await?;
    let server = get(
        &format!("{}/library/sections", connection.url),
        &connection.secret,
        &id,
    )
    .await?;
    Ok(format!(
        "Plex · {} · {} libraries",
        user["username"]
            .as_str()
            .or(user["title"].as_str())
            .unwrap_or("signed in"),
        list(&server, "Directory").len()
    ))
}

// ---------- sign-in (PIN link) ----------

/// A sign-in started at Plex: the code to approve at plex.tv/link (or the link with it).
#[derive(Debug, Serialize, ToSchema)]
pub struct PlexPin {
    pub id: i64,
    pub code: String,
    /// Opens Plex's page that approves this sign-in.
    pub url: String,
}

pub async fn start_pin(plex_tv: &str, client_id: &str) -> Result<PlexPin> {
    let pin = post(
        &format!("{plex_tv}/api/v2/pins?strong=true"),
        None,
        client_id,
    )
    .await?;
    let id = pin["id"]
        .as_i64()
        .ok_or_else(|| anyhow!("Plex gave no sign-in code"))?;
    let code = pin["code"].as_str().unwrap_or_default().to_owned();
    Ok(PlexPin {
        id,
        url: format!(
            "https://app.plex.tv/auth#?clientID={client_id}&code={code}&context%5Bdevice%5D%5Bproduct%5D=Lithium"
        ),
        code,
    })
}

/// The sign-in's token once approved.
pub async fn poll_pin(plex_tv: &str, client_id: &str, id: i64) -> Result<Option<String>> {
    let pin = get(&format!("{plex_tv}/api/v2/pins/{id}"), "", client_id).await?;
    Ok(pin["authToken"]
        .as_str()
        .filter(|t| !t.is_empty())
        .map(str::to_owned))
}

/// The account's own Plex Media Servers: (id, name, best address).
pub async fn servers(
    plex_tv: &str,
    token: &str,
    client_id: &str,
) -> Result<Vec<(String, String, String)>> {
    let resources = get(
        &format!("{plex_tv}/api/v2/resources?includeHttps=1"),
        token,
        client_id,
    )
    .await?;
    Ok(resources
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|r| {
            r["provides"].as_str().is_some_and(|p| p.contains("server"))
                && r["owned"].as_bool().unwrap_or(false)
        })
        .filter_map(|r| {
            let connections = r["connections"].as_array().cloned().unwrap_or_default();
            // A local address first: the servers share the network.
            let uri = connections
                .iter()
                .find(|c| c["local"].as_bool().unwrap_or(false))
                .or(connections.first())?["uri"]
                .as_str()?
                .to_owned();
            Some((
                r["clientIdentifier"].as_str()?.to_owned(),
                r["name"].as_str().unwrap_or("Plex").to_owned(),
                uri,
            ))
        })
        .collect())
}

// ---------- people ----------

/// A Plex Home person: (uuid, name, is the account's owner).
async fn people(
    options: &Options,
    owner_token: &str,
    client_id: &str,
) -> Result<Vec<(String, String, bool)>> {
    match get(
        &format!("{}/api/v2/home/users", options.plex_tv()),
        owner_token,
        client_id,
    )
    .await
    {
        Ok(home) => Ok(home["users"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|u| {
                Some((
                    u["uuid"].as_str()?.to_owned(),
                    u["title"]
                        .as_str()
                        .or(u["username"].as_str())
                        .unwrap_or("Plex user")
                        .to_owned(),
                    u["admin"].as_bool().unwrap_or(false),
                ))
            })
            .collect()),
        // No Plex Home: only the account itself.
        Err(_) => {
            let me = get(
                &format!("{}/api/v2/user", options.plex_tv()),
                owner_token,
                client_id,
            )
            .await?;
            Ok(vec![(
                me["uuid"].as_str().unwrap_or("me").to_owned(),
                me["title"]
                    .as_str()
                    .or(me["username"].as_str())
                    .unwrap_or("Plex")
                    .to_owned(),
                true,
            )])
        }
    }
}

/// Refreshes the connection's people, mapping new ones to the Lithium account of the same name.
pub async fn refresh_people(state: &AppState, connection: &Connection) -> Result<()> {
    let options = Options::of(connection);
    let client_id = options
        .client_id
        .clone()
        .unwrap_or_else(|| "lithium".into());
    for (uuid, name, _) in people(&options, &connection.secret, &client_id).await? {
        let user: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM users WHERE kind = 'local' AND (lower(username) = lower(?1) OR lower(display_name) = lower(?1)) LIMIT 1",
        )
        .bind(&name)
        .fetch_optional(&state.db)
        .await?;
        sqlx::query(
            "INSERT INTO app_connection_users (connection_id, external_id, external_name, user_id) VALUES (?, ?, ?, ?)
             ON CONFLICT (connection_id, external_id) DO UPDATE SET external_name = excluded.external_name",
        )
        .bind(connection.id)
        .bind(&uuid)
        .bind(&name)
        .bind(user)
        .execute(&state.db)
        .await?;
    }
    Ok(())
}

/// A person's token for the server: the owner's own, else switched to them at plex.tv.
async fn person_token(
    options: &Options,
    owner_token: &str,
    client_id: &str,
    uuid: &str,
    owner: bool,
) -> Result<String> {
    if owner {
        return Ok(owner_token.to_owned());
    }
    let switched = post(
        &format!("{}/api/v2/home/users/{uuid}/switch", options.plex_tv()),
        Some(owner_token),
        client_id,
    )
    .await?;
    let token = switched["authToken"]
        .as_str()
        .ok_or_else(|| anyhow!("Plex gave no token for a Home person"))?
        .to_owned();
    let Some(server) = &options.server_id else {
        return Ok(token);
    };
    let resources = get(
        &format!("{}/api/v2/resources?includeHttps=1", options.plex_tv()),
        &token,
        client_id,
    )
    .await?;
    Ok(resources
        .as_array()
        .and_then(|list| {
            list.iter()
                .find(|r| r["clientIdentifier"].as_str() == Some(server))
        })
        .and_then(|r| r["accessToken"].as_str())
        .map_or(token, str::to_owned))
}

// ---------- matching ----------

/// Lithium's ids of a Plex item's `Guid` list: `tmdb://603` → (`tmdb`, `603`).
pub fn guid_ids(item: &Value) -> Vec<(&'static str, String)> {
    let mut ids: Vec<(&'static str, String)> = item["Guid"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|g| g["id"].as_str())
        .chain(item["guid"].as_str())
        .filter_map(|guid| {
            let (scheme, id) = guid.split_once("://")?;
            let provider = match scheme {
                "tmdb" => "tmdb",
                "imdb" => "imdb",
                "tvdb" => "thetvdb",
                "mbid" => "musicbrainz",
                _ => return None,
            };
            Some((
                provider,
                id.split(['?', '/']).next().unwrap_or(id).to_owned(),
            ))
        })
        .collect();
    ids.dedup();
    ids
}

/// Lowercase letters and digits only: "The Matrix: Reloaded" → "thematrixreloaded".
pub fn normal(title: &str) -> String {
    title
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Lithium's items, ready to match Plex's.
#[derive(Default)]
pub struct Index {
    by_id: HashMap<(String, &'static str, String), i64>,
    by_title: HashMap<(String, String, Option<i64>), i64>,
    episodes: HashMap<(i64, i64, i64), i64>,
    tracks: HashMap<(String, String, String), i64>,
}

impl Index {
    pub async fn load(state: &AppState) -> Result<Self> {
        let mut index = Self::default();
        let rows: Vec<(i64, String, String, Option<i64>, String)> = sqlx::query_as(
            "SELECT id, kind, title, year, coalesce(external_ids, '{}') FROM items WHERE kind IN ('movie', 'show', 'track')",
        )
        .fetch_all(&state.db)
        .await?;
        for (id, kind, title, year, ids) in rows {
            let ids: HashMap<String, Value> = serde_json::from_str(&ids).unwrap_or_default();
            for provider in ["tmdb", "imdb", "thetvdb", "musicbrainz"] {
                if let Some(value) = ids.get(provider) {
                    let value = value
                        .as_str()
                        .map_or_else(|| value.to_string(), str::to_owned);
                    index.by_id.insert((kind.clone(), provider, value), id);
                }
            }
            index
                .by_title
                .entry((kind, normal(&title), year))
                .or_insert(id);
        }
        let episodes: Vec<(i64, i64, i64, i64)> = sqlx::query_as(
            "SELECT e.id, s.parent_id, s.index_number, e.index_number FROM items e JOIN items s ON s.id = e.parent_id
             WHERE e.kind = 'episode' AND s.kind = 'season' AND s.index_number IS NOT NULL AND e.index_number IS NOT NULL",
        )
        .fetch_all(&state.db)
        .await?;
        for (id, show, season, episode) in episodes {
            index.episodes.insert((show, season, episode), id);
        }
        let tracks: Vec<(i64, String, String, String)> = sqlx::query_as(
            "SELECT t.id, ar.title, al.title, t.title FROM items t JOIN items al ON al.id = t.parent_id JOIN items ar ON ar.id = al.parent_id
             WHERE t.kind = 'track'",
        )
        .fetch_all(&state.db)
        .await?;
        for (id, artist, album, title) in tracks {
            index
                .tracks
                .insert((normal(&artist), normal(&album), normal(&title)), id);
        }
        Ok(index)
    }

    /// A Plex movie, show or track (by its ids, then its names).
    pub fn find(&self, kind: &str, item: &Value) -> Option<i64> {
        for (provider, id) in guid_ids(item) {
            if let Some(found) = self.by_id.get(&(kind.to_owned(), provider, id)) {
                return Some(*found);
            }
        }
        let title = normal(item["title"].as_str().unwrap_or_default());
        if kind == "track" {
            let artist = normal(
                item["grandparentTitle"]
                    .as_str()
                    .or(item["originalTitle"].as_str())
                    .unwrap_or_default(),
            );
            let album = normal(item["parentTitle"].as_str().unwrap_or_default());
            return self.tracks.get(&(artist, album, title)).copied();
        }
        // By title only with the year: the same title of another year is another title.
        let year = item["year"].as_i64();
        year.and_then(|y| {
            self.by_title
                .get(&(kind.to_owned(), title, Some(y)))
                .copied()
        })
    }

    pub fn episode(&self, show: i64, season: i64, episode: i64) -> Option<i64> {
        self.episodes.get(&(show, season, episode)).copied()
    }
}

// ---------- sync ----------

/// Plex's time (seconds since 1970) as Lithium stores times.
fn plex_time(seconds: i64) -> String {
    chrono::DateTime::from_timestamp(seconds.max(0), 0)
        .unwrap_or_default()
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string()
}

/// Applies a person's Plex state of an item when it's newer than Lithium's: watched (and play
/// count), and the position. Returns whether it changed anything.
async fn apply_state(state: &AppState, user: i64, item: i64, plex: &Value) -> Result<bool> {
    let Some(viewed) = plex["lastViewedAt"].as_i64() else {
        return Ok(false);
    };
    let count = plex["viewCount"].as_i64().unwrap_or(0);
    let offset = plex["viewOffset"].as_f64().unwrap_or(0.0) / 1000.0;
    if count == 0 && offset <= 0.0 {
        return Ok(false);
    }
    let duration = plex["duration"].as_f64().unwrap_or(0.0) / 1000.0;
    // Watched before and started again: the position counts.
    let watched = count > 0;
    let position = if offset > 0.0 { offset } else { 0.0 };
    let changed = sqlx::query(
        "INSERT INTO user_item_state (user_id, item_id, position, duration, watched, play_count, last_played_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (user_id, item_id) DO UPDATE SET position = ?3, duration = ?4, watched = max(watched, ?5),
             play_count = max(play_count, ?6), last_played_at = ?7
         WHERE user_item_state.last_played_at IS NULL OR user_item_state.last_played_at < ?7",
    )
    .bind(user)
    .bind(item)
    .bind(position)
    .bind(duration)
    .bind(watched)
    .bind(count)
    .bind(plex_time(viewed))
    .execute(&state.db)
    .await?
    .rows_affected();
    Ok(changed > 0)
}

async fn mark(state: &AppState, connection: i64, key: &str) -> Result<Option<String>> {
    Ok(
        sqlx::query_scalar("SELECT value FROM app_sync_marks WHERE connection_id = ? AND key = ?")
            .bind(connection)
            .bind(key)
            .fetch_optional(&state.db)
            .await?,
    )
}

async fn set_mark(state: &AppState, connection: i64, key: &str, value: &str) -> Result<()> {
    sqlx::query("INSERT INTO app_sync_marks (connection_id, key, value) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value")
        .bind(connection)
        .bind(key)
        .bind(value)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// Syncs every mapped person from Plex.
pub async fn sync(state: &AppState, connection: &Connection) -> Result<SyncResult> {
    let options = Options::of(connection);
    let client_id = options
        .client_id
        .clone()
        .unwrap_or_else(|| "lithium".into());
    let base = connection.url.as_str();
    let owner_token = connection.secret.as_str();
    refresh_people(state, connection).await?;
    let index = Index::load(state).await?;
    let mut result = SyncResult::default();
    let mut unmatched = HashSet::new();

    let sections: Vec<(String, String)> = list(
        &get(&format!("{base}/library/sections"), owner_token, &client_id).await?,
        "Directory",
    )
    .into_iter()
    .filter_map(|d| {
        Some((
            d["key"].as_str()?.to_owned(),
            d["type"].as_str()?.to_owned(),
        ))
    })
    .filter(|(key, _)| {
        options
            .sections
            .as_ref()
            .is_none_or(|keys| keys.contains(key))
    })
    .collect();

    let mapped: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT external_id, external_name, user_id FROM app_connection_users WHERE connection_id = ? AND user_id IS NOT NULL",
    )
    .bind(connection.id)
    .fetch_all(&state.db)
    .await?;
    let owners: HashSet<String> = people(&options, owner_token, &client_id)
        .await?
        .into_iter()
        .filter(|(_, _, owner)| *owner)
        .map(|(uuid, _, _)| uuid)
        .collect();
    // Plex's item keys → Lithium items, for history and playlists.
    let mut keys: HashMap<String, i64> = HashMap::new();

    for (uuid, name, user) in &mapped {
        let token = person_token(
            &options,
            owner_token,
            &client_id,
            uuid,
            owners.contains(uuid),
        )
        .await?;
        for (section, kind) in &sections {
            let mut seen = |item: &Value, found: Option<i64>, result: &mut SyncResult| {
                let key = item["ratingKey"].as_str().unwrap_or_default().to_owned();
                match found {
                    Some(id) => {
                        keys.insert(key, id);
                    }
                    None => {
                        if unmatched.insert(key) {
                            let title = item["title"].as_str().unwrap_or("?");
                            let label =
                                match (item["grandparentTitle"].as_str(), item["year"].as_i64()) {
                                    (Some(parent), _) => format!("{parent} · {title}"),
                                    (None, Some(year)) => format!("{title} ({year})"),
                                    _ => title.to_owned(),
                                };
                            result.unmatched(label);
                        }
                    }
                }
                found
            };
            let leaves: Vec<(Value, Option<i64>)> = match kind.as_str() {
                "movie" => all(
                    base,
                    &format!("/library/sections/{section}/all?type=1&includeGuids=1"),
                    &token,
                    &client_id,
                )
                .await?
                .into_iter()
                .map(|m| {
                    let found = index.find("movie", &m);
                    (m, found)
                })
                .collect(),
                "show" => {
                    let shows: HashMap<String, Option<i64>> = all(
                        base,
                        &format!("/library/sections/{section}/all?type=2&includeGuids=1"),
                        &token,
                        &client_id,
                    )
                    .await?
                    .into_iter()
                    .map(|s| {
                        (
                            s["ratingKey"].as_str().unwrap_or_default().to_owned(),
                            index.find("show", &s),
                        )
                    })
                    .collect();
                    all(
                        base,
                        &format!("/library/sections/{section}/all?type=4&includeGuids=1"),
                        &token,
                        &client_id,
                    )
                    .await?
                    .into_iter()
                    .map(|e| {
                        let show = e["grandparentRatingKey"]
                            .as_str()
                            .and_then(|k| shows.get(k).copied().flatten());
                        let found = show.and_then(|s| {
                            index.episode(s, e["parentIndex"].as_i64()?, e["index"].as_i64()?)
                        });
                        (e, found)
                    })
                    .collect()
                }
                "artist" => all(
                    base,
                    &format!("/library/sections/{section}/all?type=10&includeGuids=1"),
                    &token,
                    &client_id,
                )
                .await?
                .into_iter()
                .map(|t| {
                    let found = index.find("track", &t);
                    (t, found)
                })
                .collect(),
                _ => Vec::new(),
            };
            for (plex, found) in leaves {
                let Some(item) = seen(&plex, found, &mut result) else {
                    continue;
                };
                if options.watched && apply_state(state, *user, item, &plex).await? {
                    result.count("watched or resumed");
                }
                if options.ratings
                    && let Some(rating) = plex["userRating"].as_f64()
                {
                    sqlx::query(&format!(
                        "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (?, ?, ?, {})
                         ON CONFLICT (user_id, item_id) DO UPDATE SET rating = excluded.rating, rated_at = excluded.rated_at
                         WHERE user_ratings.rating != excluded.rating",
                        crate::auth::NOW
                    ))
                    .bind(user)
                    .bind(item)
                    .bind(rating.clamp(0.0, 10.0))
                    .execute(&state.db)
                    .await?;
                    result.count("ratings");
                }
            }
        }
        if options.playlists {
            playlists(
                state,
                connection.id,
                &options,
                base,
                &token,
                &client_id,
                name,
                *user,
                &keys,
                &mut result,
            )
            .await?;
        }
    }
    if options.history {
        history(
            state,
            connection.id,
            base,
            owner_token,
            &client_id,
            &mapped,
            &keys,
            &mut result,
        )
        .await?;
    }
    if options.playlists
        && let Some((_, _, owner)) = mapped.iter().find(|(uuid, _, _)| owners.contains(uuid))
    {
        let viewers: Vec<i64> = mapped
            .iter()
            .map(|(_, _, u)| *u)
            .filter(|u| u != owner)
            .collect();
        for (section, _) in &sections {
            collections(
                state,
                connection.id,
                &options,
                base,
                owner_token,
                &client_id,
                section,
                *owner,
                &viewers,
                &keys,
                &mut result,
            )
            .await?;
        }
    }
    Ok(result)
}

/// A Plex playlist or collection Lithium can copy.
#[derive(Debug, Serialize, ToSchema)]
pub struct PlexPlaylist {
    /// Plex's key for it (what `playlist_keys` holds).
    pub key: String,
    pub title: String,
    /// Whose playlist it is, or the library a collection is in.
    pub from: String,
    pub collection: bool,
    /// How many items it has in Plex.
    pub count: i64,
}

/// A Plex library, to choose which ones are read.
#[derive(Debug, Serialize, ToSchema)]
pub struct PlexSection {
    /// Plex's key for it (what `sections` holds).
    pub key: String,
    pub title: String,
    /// `movie`, `show`, `artist` or `photo`.
    pub kind: String,
}

/// The Plex server's libraries.
pub async fn section_choices(connection: &Connection) -> Result<Vec<PlexSection>> {
    let client_id = Options::of(connection)
        .client_id
        .unwrap_or_else(|| "lithium".into());
    let answer = get(
        &format!("{}/library/sections", connection.url),
        &connection.secret,
        &client_id,
    )
    .await?;
    Ok(list(&answer, "Directory")
        .into_iter()
        .filter_map(|d| {
            Some(PlexSection {
                key: d["key"].as_str()?.to_owned(),
                title: d["title"].as_str()?.to_owned(),
                kind: d["type"].as_str()?.to_owned(),
            })
        })
        .collect())
}

/// The playlists of the people mapped to Lithium accounts, and the collections of the libraries
/// read (when the account's owner is mapped: collections come over with them), as the sync sees them.
pub async fn playlist_choices(
    state: &AppState,
    connection: &Connection,
) -> Result<Vec<PlexPlaylist>> {
    let options = Options::of(connection);
    let client_id = options
        .client_id
        .clone()
        .unwrap_or_else(|| "lithium".into());
    let base = connection.url.as_str();
    let owner_token = connection.secret.as_str();
    refresh_people(state, connection).await?;
    let mapped: Vec<(String, String)> = sqlx::query_as(
        "SELECT external_id, external_name FROM app_connection_users WHERE connection_id = ? AND user_id IS NOT NULL ORDER BY external_name",
    )
    .bind(connection.id)
    .fetch_all(&state.db)
    .await?;
    let owners: HashSet<String> = people(&options, owner_token, &client_id)
        .await?
        .into_iter()
        .filter(|(_, _, owner)| *owner)
        .map(|(uuid, _, _)| uuid)
        .collect();
    let mut found = Vec::new();
    let mut keys = HashSet::new();
    for (uuid, name) in &mapped {
        let token = person_token(
            &options,
            owner_token,
            &client_id,
            uuid,
            owners.contains(uuid),
        )
        .await?;
        for playlist in all(base, "/playlists", &token, &client_id).await? {
            let (Some(key), Some(title)) =
                (playlist["ratingKey"].as_str(), playlist["title"].as_str())
            else {
                continue;
            };
            if keys.insert(key.to_owned()) {
                found.push(PlexPlaylist {
                    key: key.to_owned(),
                    title: title.to_owned(),
                    from: name.clone(),
                    collection: false,
                    count: playlist["leafCount"].as_i64().unwrap_or(0),
                });
            }
        }
    }
    if mapped.iter().any(|(uuid, _)| owners.contains(uuid)) {
        let sections = list(
            &get(&format!("{base}/library/sections"), owner_token, &client_id).await?,
            "Directory",
        );
        for section in sections {
            let (Some(key), Some(library)) = (section["key"].as_str(), section["title"].as_str())
            else {
                continue;
            };
            if options
                .sections
                .as_ref()
                .is_some_and(|keys| !keys.iter().any(|k| k == key))
            {
                continue;
            }
            for collection in all(
                base,
                &format!("/library/sections/{key}/collections"),
                owner_token,
                &client_id,
            )
            .await?
            {
                let (Some(key), Some(title)) = (
                    collection["ratingKey"].as_str(),
                    collection["title"].as_str(),
                ) else {
                    continue;
                };
                if keys.insert(key.to_owned()) {
                    found.push(PlexPlaylist {
                        key: key.to_owned(),
                        title: title.to_owned(),
                        from: library.to_owned(),
                        collection: true,
                        count: collection["childCount"].as_i64().unwrap_or(0),
                    });
                }
            }
        }
    }
    Ok(found)
}

/// A Plex play list of items (playlist or collection) as Lithium items, in order.
async fn entries(
    base: &str,
    path: &str,
    token: &str,
    client_id: &str,
    keys: &HashMap<String, i64>,
) -> Result<Vec<i64>> {
    Ok(all(base, path, token, client_id)
        .await?
        .iter()
        .filter_map(|i| i["ratingKey"].as_str().and_then(|k| keys.get(k)).copied())
        .collect())
}

/// The Lithium playlist made from a Plex one (made once), with the new items added.
#[allow(clippy::too_many_arguments)]
async fn copy_playlist(
    state: &AppState,
    connection: i64,
    mark_key: &str,
    name: &str,
    owner: i64,
    items: Vec<i64>,
    result: &mut SyncResult,
) -> Result<i64> {
    let id = match mark(state, connection, mark_key)
        .await?
        .and_then(|v| v.parse::<i64>().ok())
    {
        // Still there (a person may have deleted it: then it's made again).
        Some(id)
            if sqlx::query_scalar::<_, i64>("SELECT count(*) FROM playlists WHERE id = ?")
                .bind(id)
                .fetch_one(&state.db)
                .await?
                > 0 =>
        {
            id
        }
        _ => {
            let id = crate::api::playlists::insert(
                state,
                owner,
                name,
                Some("From Plex"),
                None,
                "manual",
                None,
            )
            .await
            .map_err(|e| anyhow!("{e}"))?;
            set_mark(state, connection, mark_key, &id.to_string()).await?;
            result.count("playlists");
            id
        }
    };
    let added = crate::api::playlists::append(state, id, owner, items.into_iter())
        .await
        .map_err(|e| anyhow!("{e}"))?;
    if added > 0 {
        result
            .counts
            .entry("playlist items".into())
            .and_modify(|n| *n += added)
            .or_insert(added);
    }
    Ok(id)
}

#[allow(clippy::too_many_arguments)]
async fn playlists(
    state: &AppState,
    connection: i64,
    options: &Options,
    base: &str,
    token: &str,
    client_id: &str,
    person: &str,
    user: i64,
    keys: &HashMap<String, i64>,
    result: &mut SyncResult,
) -> Result<()> {
    for playlist in all(base, "/playlists", token, client_id).await? {
        let (Some(key), Some(title)) = (playlist["ratingKey"].as_str(), playlist["title"].as_str())
        else {
            continue;
        };
        if !options.copies(key) {
            continue;
        }
        let items = entries(
            base,
            &format!("/playlists/{key}/items"),
            token,
            client_id,
            keys,
        )
        .await?;
        if items.is_empty() {
            continue;
        }
        copy_playlist(
            state,
            connection,
            &format!("playlist {person} {key}"),
            title,
            user,
            items,
            result,
        )
        .await?;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn collections(
    state: &AppState,
    connection: i64,
    options: &Options,
    base: &str,
    token: &str,
    client_id: &str,
    section: &str,
    owner: i64,
    viewers: &[i64],
    keys: &HashMap<String, i64>,
    result: &mut SyncResult,
) -> Result<()> {
    for collection in all(
        base,
        &format!("/library/sections/{section}/collections"),
        token,
        client_id,
    )
    .await?
    {
        let (Some(key), Some(title)) = (
            collection["ratingKey"].as_str(),
            collection["title"].as_str(),
        ) else {
            continue;
        };
        if !options.copies(key) {
            continue;
        }
        let items = entries(
            base,
            &format!("/library/collections/{key}/children"),
            token,
            client_id,
            keys,
        )
        .await?;
        if items.is_empty() {
            continue;
        }
        let id = copy_playlist(
            state,
            connection,
            &format!("collection {key}"),
            title,
            owner,
            items,
            result,
        )
        .await?;
        // Shared with the household, to view.
        for viewer in viewers {
            sqlx::query("INSERT OR IGNORE INTO playlist_members (playlist_id, user_id, role) VALUES (?, ?, 'view')")
                .bind(id)
                .bind(viewer)
                .execute(&state.db)
                .await?;
        }
    }
    Ok(())
}

/// Plex plays since the last run, as Lithium plays at their dates (each once).
#[allow(clippy::too_many_arguments)]
async fn history(
    state: &AppState,
    connection: i64,
    base: &str,
    token: &str,
    client_id: &str,
    mapped: &[(String, String, i64)],
    keys: &HashMap<String, i64>,
    result: &mut SyncResult,
) -> Result<()> {
    // The server's accounts, by name: its history names plays by account id.
    let accounts: HashMap<i64, i64> = list(
        &get(&format!("{base}/accounts"), token, client_id).await?,
        "Account",
    )
    .into_iter()
    .filter_map(|a| {
        let name = a["name"].as_str()?;
        let user = mapped
            .iter()
            .find(|(_, n, _)| n.eq_ignore_ascii_case(name))?
            .2;
        Some((a["id"].as_i64()?, user))
    })
    .collect();
    let since: i64 = mark(state, connection, "history since")
        .await?
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let mut latest = since;
    for play in all(
        base,
        &format!("/status/sessions/history/all?sort=viewedAt:asc&viewedAt>={since}"),
        token,
        client_id,
    )
    .await?
    {
        let (Some(viewed), Some(account)) = (play["viewedAt"].as_i64(), play["accountID"].as_i64())
        else {
            continue;
        };
        latest = latest.max(viewed);
        let (Some(user), Some(item)) = (
            accounts.get(&account),
            play["ratingKey"].as_str().and_then(|k| keys.get(k)),
        ) else {
            continue;
        };
        let history_key = format!(
            "history {}",
            play["historyKey"]
                .as_str()
                .map_or_else(|| format!("{account}-{viewed}"), str::to_owned)
        );
        if mark(state, connection, &history_key).await?.is_some() {
            continue;
        }
        let duration: f64 = sqlx::query_scalar(
            "SELECT coalesce(max(duration), 0) FROM user_item_state WHERE item_id = ?",
        )
        .bind(item)
        .fetch_one(&state.db)
        .await?;
        sqlx::query(
            "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, seconds)
             VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%SZ', ?3 - ?4, 'unixepoch'), strftime('%Y-%m-%dT%H:%M:%SZ', ?3, 'unixepoch'), ?4, ?4, ?4)",
        )
        .bind(user)
        .bind(item)
        .bind(viewed)
        .bind(duration)
        .execute(&state.db)
        .await?;
        set_mark(state, connection, &history_key, "1").await?;
        result.count("plays");
    }
    set_mark(state, connection, "history since", &latest.to_string()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn plex_guids_name_lithium_ids() {
        let item = json!({ "guid": "plex://movie/5d77", "Guid": [{ "id": "imdb://tt0133093" }, { "id": "tmdb://603" }, { "id": "tvdb://81189" }] });
        assert_eq!(
            guid_ids(&item),
            vec![
                ("imdb", "tt0133093".into()),
                ("tmdb", "603".into()),
                ("thetvdb", "81189".into())
            ]
        );
        assert!(guid_ids(&json!({ "guid": "plex://movie/5d77" })).is_empty());
    }

    #[test]
    fn titles_compare_without_case_or_punctuation() {
        assert_eq!(
            normal("The Matrix: Reloaded!"),
            normal("the matrix reloaded")
        );
    }

    #[test]
    fn the_index_matches_by_id_then_by_title_and_year() {
        let mut index = Index::default();
        index
            .by_id
            .insert(("movie".into(), "tmdb", "603".into()), 1);
        index
            .by_title
            .insert(("movie".into(), normal("Heat"), Some(1995)), 2);
        index.tracks.insert(
            (
                normal("Daft Punk"),
                normal("Discovery"),
                normal("One More Time"),
            ),
            3,
        );
        assert_eq!(
            index.find(
                "movie",
                &json!({ "Guid": [{ "id": "tmdb://603" }], "title": "x" })
            ),
            Some(1)
        );
        assert_eq!(
            index.find("movie", &json!({ "title": "HEAT", "year": 1995 })),
            Some(2)
        );
        assert_eq!(
            index.find("movie", &json!({ "title": "Heat", "year": 2024 })),
            None,
            "another year is another film"
        );
        assert_eq!(
            index.find("movie", &json!({ "title": "Heat" })),
            None,
            "no year: not by title"
        );
        assert_eq!(index.find("track", &json!({ "title": "One more time", "parentTitle": "Discovery", "grandparentTitle": "Daft Punk" })), Some(3));
    }
}
