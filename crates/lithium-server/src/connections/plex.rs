//! Plex: each mapped Plex Home person's watch state, history, playlists and ratings, and the
//! libraries' collections. Read with each person's own token; nothing is written to Plex.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use super::matching::{Track, Tracks, normal};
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
    /// The Plex playlists and collections to copy (their keys); all when absent. A new connection
    /// starts with none, so the person chooses before anything comes over.
    pub playlist_keys: Option<Vec<String>>,
    /// The server's Plex id (to find each person's token for it).
    pub server_id: Option<String>,
    /// This Lithium's id at Plex (sign-in and tokens).
    pub client_id: Option<String>,
    /// plex.tv's address (tests point it at a stub).
    pub plex_tv: Option<String>,
    /// Asks Plex to rescan the folders each imported download touched (the server's connection).
    #[serde(default = "yes")]
    pub rescan: bool,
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
        let answer = get(&url, token, client_id).await?;
        let page = list(&answer, "Metadata");
        // Plex may send fewer than asked: its total says when the list ends.
        let done = page.is_empty()
            || answer["MediaContainer"]["totalSize"]
                .as_u64()
                .map_or(page.len() < PAGE, |total| {
                    (items.len() + page.len()) as u64 >= total
                });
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

// ---------- rescan after an import ----------

/// Plex's library type for a wanted title's kind.
fn library_type(kind: &str) -> Option<&'static str> {
    match kind {
        "movie" => Some("movie"),
        "show" => Some("show"),
        "album" => Some("artist"),
        _ => None,
    }
}

/// What to ask Plex: (library key, folder to scan; None: the whole library). `sections` is
/// `/library/sections`' `Directory` list. A folder inside one of a library's locations (by whole path
/// components) is scanned alone there; the others make every library of `kind` rescan in full.
fn rescans(sections: &[Value], kind: &str, folders: &[PathBuf]) -> Vec<(String, Option<String>)> {
    let mut asks: Vec<(String, Option<String>)> = Vec::new();
    let mut push = |ask: (String, Option<String>)| {
        if !asks.contains(&ask) {
            asks.push(ask);
        }
    };
    for folder in folders {
        let holder = sections.iter().find(|section| {
            section["Location"].as_array().is_some_and(|locations| {
                locations.iter().any(|l| {
                    l["path"]
                        .as_str()
                        .is_some_and(|path| folder.starts_with(Path::new(path)))
                })
            })
        });
        match holder {
            Some(section) => push((key_of(section), Some(folder.to_string_lossy().into_owned()))),
            None => {
                for section in sections
                    .iter()
                    .filter(|s| library_type(kind).is_some_and(|t| s["type"].as_str() == Some(t)))
                {
                    push((key_of(section), None));
                }
            }
        }
    }
    asks
}

/// A library's key (Plex sends it as a string; a number is taken too).
fn key_of(section: &Value) -> String {
    match &section["key"] {
        Value::String(key) => key.clone(),
        other => other.to_string(),
    }
}

/// Asks the server's Plex (not a person's own) to rescan `folders`, the ones an import of a `kind`
/// title touched, unless its "rescan" option is off.
pub async fn rescan(state: &AppState, kind: &str, folders: &[PathBuf]) -> Result<()> {
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM app_connections WHERE kind = 'plex' AND owner_user_id IS NULL",
    )
    .fetch_all(&state.db)
    .await?;
    for id in ids {
        let Some(connection) = super::load(state, id).await? else {
            continue;
        };
        let options = Options::of(&connection);
        if !options.rescan {
            continue;
        }
        let client_id = options.client_id.as_deref().unwrap_or("lithium");
        let sections = get(
            &format!("{}/library/sections", connection.url),
            &connection.secret,
            client_id,
        )
        .await?;
        for (key, folder) in rescans(&list(&sections, "Directory"), kind, folders) {
            let mut url = reqwest::Url::parse(&format!(
                "{}/library/sections/{key}/refresh",
                connection.url
            ))?;
            if let Some(folder) = folder {
                url.query_pairs_mut().append_pair("path", &folder);
            }
            send(url.as_str(), &connection.secret, client_id).await?;
        }
    }
    Ok(())
}

/// A request to Plex whose answer has no body to read (a refresh answers 200, empty).
async fn send(url: &str, token: &str, client_id: &str) -> Result<()> {
    let response = client()
        .get(url)
        .header("X-Plex-Token", token)
        .header("X-Plex-Client-Identifier", client_id)
        .header("X-Plex-Product", "Lithium")
        .send()
        .await
        .map_err(|e| anyhow!("Plex can't be reached: {e}"))?;
    match response.status().as_u16() {
        200..=299 => Ok(()),
        401 | 403 => bail!("Plex refused the token: sign in with Plex again"),
        status => bail!("Plex answered {status}"),
    }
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
    let mut servers = Vec::new();
    for r in resources.as_array().cloned().unwrap_or_default() {
        if !(r["provides"].as_str().is_some_and(|p| p.contains("server"))
            && r["owned"].as_bool().unwrap_or(false))
        {
            continue;
        }
        let (Some(id), Some(uri)) = (
            r["clientIdentifier"].as_str(),
            reachable(&r["connections"], token, client_id).await,
        ) else {
            continue;
        };
        servers.push((
            id.to_owned(),
            r["name"].as_str().unwrap_or("Plex").to_owned(),
            uri,
        ));
    }
    Ok(servers)
}

/// The first of a server's addresses that answers: local ones first (the servers may share the
/// network), Plex's relay last. When none answers (yet), the first local one.
async fn reachable(connections: &Value, token: &str, client_id: &str) -> Option<String> {
    let mut connections: Vec<&Value> = connections.as_array()?.iter().collect();
    connections.sort_by_key(|c| {
        (
            !c["local"].as_bool().unwrap_or(false),
            c["relay"].as_bool().unwrap_or(false),
        )
    });
    let uris: Vec<&str> = connections
        .iter()
        .filter_map(|c| c["uri"].as_str())
        .collect();
    for uri in &uris {
        let answers = client()
            .get(format!("{uri}/identity"))
            .header("X-Plex-Token", token)
            .header("X-Plex-Client-Identifier", client_id)
            .timeout(std::time::Duration::from_secs(5))
            .send()
            .await
            .is_ok_and(|r| r.status().is_success());
        if answers {
            return Some((*uri).to_owned());
        }
    }
    uris.first().map(|u| (*u).to_owned())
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
        super::add_person(state, connection.id, &uuid, &name).await?;
    }
    Ok(())
}

/// What a run reads with: the Plex server, the token for it, and the Plex people who are the account's
/// owners (their token is that one).
struct Reach {
    base: String,
    token: String,
    owners: HashSet<String>,
    /// Whether the account owns the server (only its owner gets the dated play history).
    owned: bool,
}

/// The server's connection: its people refreshed. A person's own Plex: the server they chose, at its
/// best address and with its own token for them (a shared server needs it), and only them.
async fn reach(
    state: &AppState,
    connection: &Connection,
    options: &Options,
    client_id: &str,
) -> Result<Reach> {
    if connection.owner.is_none() {
        refresh_people(state, connection).await?;
        let owners = people(options, &connection.secret, client_id)
            .await?
            .into_iter()
            .filter(|(_, _, owner)| *owner)
            .map(|(uuid, _, _)| uuid)
            .collect();
        return Ok(Reach {
            base: connection.url.clone(),
            token: connection.secret.clone(),
            owners,
            owned: true,
        });
    }
    let server = options
        .server_id
        .as_deref()
        .ok_or_else(|| anyhow!("choose your Plex server first"))?;
    let resources = get(
        &format!("{}/api/v2/resources?includeHttps=1", options.plex_tv()),
        &connection.secret,
        client_id,
    )
    .await?;
    let found = resources
        .as_array()
        .and_then(|list| {
            list.iter()
                .find(|r| r["clientIdentifier"].as_str() == Some(server))
        })
        .ok_or_else(|| anyhow!("your Plex account no longer opens that server: choose another"))?;
    let token = found["accessToken"]
        .as_str()
        .unwrap_or(&connection.secret)
        .to_owned();
    let base = reachable(&found["connections"], &token, client_id)
        .await
        .ok_or_else(|| anyhow!("Plex gives no address for that server"))?;
    let owners =
        sqlx::query_scalar("SELECT external_id FROM app_connection_users WHERE connection_id = ?")
            .bind(connection.id)
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect();
    Ok(Reach {
        base,
        token,
        owners,
        owned: found["owned"].as_bool().unwrap_or(false),
    })
}

/// A Plex server a person can import from.
#[derive(Debug, Serialize, ToSchema)]
pub struct PlexServer {
    pub id: String,
    pub name: String,
    /// The account's own; else shared with it.
    pub owned: bool,
}

/// Every Plex Media Server the account opens: its own, then those shared with it.
pub async fn every_server(plex_tv: &str, token: &str, client_id: &str) -> Result<Vec<PlexServer>> {
    let resources = get(
        &format!("{plex_tv}/api/v2/resources?includeHttps=1"),
        token,
        client_id,
    )
    .await?;
    let mut servers: Vec<PlexServer> = resources
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|r| r["provides"].as_str().is_some_and(|p| p.contains("server")))
        .filter_map(|r| {
            Some(PlexServer {
                id: r["clientIdentifier"].as_str()?.to_owned(),
                name: r["name"].as_str().unwrap_or("Plex").to_owned(),
                owned: r["owned"].as_bool().unwrap_or(false),
            })
        })
        .collect();
    servers.sort_by_key(|s| !s.owned);
    Ok(servers)
}

/// The signed-in account: (uuid, name).
pub async fn account(plex_tv: &str, token: &str, client_id: &str) -> Result<(String, String)> {
    let me = get(&format!("{plex_tv}/api/v2/user"), token, client_id).await?;
    Ok((
        me["uuid"]
            .as_str()
            .ok_or_else(|| anyhow!("Plex didn't say who signed in"))?
            .to_owned(),
        me["username"]
            .as_str()
            .or(me["title"].as_str())
            .unwrap_or("Plex")
            .to_owned(),
    ))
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

/// Lithium's items, ready to match Plex's.
#[derive(Default)]
pub struct Index {
    by_id: HashMap<(String, &'static str, String), i64>,
    by_title: HashMap<(String, String, Option<i64>), i64>,
    episodes: HashMap<(i64, i64, i64), i64>,
    tracks: Tracks,
}

impl Index {
    pub async fn load(state: &AppState) -> Result<Self> {
        let mut index = Self::default();
        let rows: Vec<(i64, String, String, Option<i64>, String)> = sqlx::query_as(
            "SELECT id, kind, title, year, coalesce(external_ids, '{}') FROM items WHERE kind IN ('movie', 'show')",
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
        index.tracks = Tracks::load(&state.db).await?;
        Ok(index)
    }

    /// A Plex movie, show or track (by its ids, then its names).
    pub fn find(&self, kind: &str, item: &Value) -> Option<i64> {
        let ids = guid_ids(item);
        if kind == "track" {
            return self.tracks.find(&Track {
                mbids: ids
                    .iter()
                    .filter(|(provider, _)| *provider == "musicbrainz")
                    .map(|(_, id)| id.as_str())
                    .collect(),
                artists: [&item["grandparentTitle"], &item["originalTitle"]]
                    .into_iter()
                    .filter_map(Value::as_str)
                    .collect(),
                album: item["parentTitle"].as_str().unwrap_or_default(),
                title: item["title"].as_str().unwrap_or_default(),
                file: item["Media"][0]["Part"][0]["file"].as_str(),
            });
        }
        for (provider, id) in ids {
            if let Some(found) = self.by_id.get(&(kind.to_owned(), provider, id)) {
                return Some(*found);
            }
        }
        let title = normal(item["title"].as_str().unwrap_or_default());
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

/// What each person may see: the library of every item, and the libraries given to each
/// person who isn't an admin. Plex's state for a title they can't see stays out of their account.
struct Sight {
    library: HashMap<i64, i64>,
    given: HashMap<i64, Option<HashSet<i64>>>,
}

impl Sight {
    async fn load(state: &AppState, users: impl Iterator<Item = i64>) -> Result<Self> {
        let library = sqlx::query_as("SELECT id, library_id FROM items")
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect();
        let mut given = HashMap::new();
        for user in users {
            let admin: bool =
                sqlx::query_scalar("SELECT role IN ('owner', 'admin') FROM users WHERE id = ?")
                    .bind(user)
                    .fetch_optional(&state.db)
                    .await?
                    .unwrap_or(false);
            let libraries = if admin {
                None
            } else {
                Some(
                    sqlx::query_scalar("SELECT library_id FROM library_access WHERE user_id = ?")
                        .bind(user)
                        .fetch_all(&state.db)
                        .await?
                        .into_iter()
                        .collect(),
                )
            };
            given.insert(user, libraries);
        }
        Ok(Self { library, given })
    }

    fn sees(&self, user: i64, item: i64) -> bool {
        match self.given.get(&user) {
            Some(None) => true,
            Some(Some(libraries)) => self
                .library
                .get(&item)
                .is_some_and(|library| libraries.contains(library)),
            None => false,
        }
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
    if changed > 0 {
        crate::sync::stamp_state(state, user, item)
            .await
            .map_err(|e| anyhow!("{e}"))?;
    }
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
    let reach = reach(state, connection, &options, &client_id).await?;
    let base = reach.base.as_str();
    let owner_token = reach.token.as_str();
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
    .collect();

    let mapped: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT external_id, external_name, user_id FROM app_connection_users WHERE connection_id = ? AND user_id IS NOT NULL",
    )
    .bind(connection.id)
    .fetch_all(&state.db)
    .await?;
    let owners = &reach.owners;
    let sight = Sight::load(state, mapped.iter().map(|(_, _, user)| *user)).await?;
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
                if !sight.sees(*user, item) {
                    result.count("hidden");
                    continue;
                }
                if options.watched && apply_state(state, *user, item, &plex).await? {
                    result.count("watched or resumed");
                }
                if options.ratings
                    && let Some(rating) = plex["userRating"].as_f64()
                {
                    sqlx::query(sqlx::AssertSqlSafe(format!(
                        "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (?, ?, ?, {})
                         ON CONFLICT (user_id, item_id) DO UPDATE SET rating = excluded.rating, rated_at = excluded.rated_at
                         WHERE user_ratings.rating != excluded.rating",
                        crate::auth::NOW
                    )))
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
                &sight,
                &mut result,
            )
            .await?;
        }
    }
    if options.history && !reach.owned {
        result.note("Plex gives dated plays only to the server's owner: watched titles came over with their last date");
    } else if options.history {
        history(
            state,
            connection.id,
            base,
            owner_token,
            &client_id,
            &mapped,
            &keys,
            &sight,
            &mut result,
        )
        .await?;
    }
    // A person's own Plex: the libraries' collections are the server's, not theirs.
    if options.playlists
        && connection.owner.is_none()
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

/// The playlists of the people mapped to Lithium accounts, and the collections of the libraries
/// (when the account's owner is mapped: collections come over with them), as the sync sees them.
pub async fn playlist_choices(
    state: &AppState,
    connection: &Connection,
) -> Result<Vec<PlexPlaylist>> {
    let options = Options::of(connection);
    let client_id = options
        .client_id
        .clone()
        .unwrap_or_else(|| "lithium".into());
    let reach = reach(state, connection, &options, &client_id).await?;
    let base = reach.base.as_str();
    let owner_token = reach.token.as_str();
    let mapped: Vec<(String, String)> = sqlx::query_as(
        "SELECT external_id, external_name FROM app_connection_users WHERE connection_id = ? AND user_id IS NOT NULL ORDER BY external_name",
    )
    .bind(connection.id)
    .fetch_all(&state.db)
    .await?;
    let owners = &reach.owners;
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
    if connection.owner.is_none() && mapped.iter().any(|(uuid, _)| owners.contains(uuid)) {
        let sections = list(
            &get(&format!("{base}/library/sections"), owner_token, &client_id).await?,
            "Directory",
        );
        for section in sections {
            let (Some(key), Some(library)) = (section["key"].as_str(), section["title"].as_str())
            else {
                continue;
            };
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

/// A Plex play list of items (playlist or collection) as Lithium items, in order, each once; and
/// how many of its entries Lithium doesn't have, and how many repeat one already in it.
async fn entries(
    base: &str,
    path: &str,
    token: &str,
    client_id: &str,
    keys: &HashMap<String, i64>,
) -> Result<(Vec<i64>, i64, i64)> {
    let (mut items, mut missing, mut repeats) = (Vec::new(), 0, 0);
    let mut seen = HashSet::new();
    for entry in all(base, path, token, client_id).await? {
        match entry["ratingKey"].as_str().and_then(|k| keys.get(k)) {
            None => missing += 1,
            Some(id) if !seen.insert(*id) => repeats += 1,
            Some(id) => items.push(*id),
        }
    }
    Ok((items, missing, repeats))
}

/// The Lithium playlist made from a Plex one (made once), with the new items added, in Plex's order.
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
    let added = crate::api::playlists::append(state, id, owner, items.iter().copied())
        .await
        .map_err(|e| anyhow!("{e}"))?;
    // Plex's order wins, also for entries copied before and for a playlist reordered in Plex.
    let moved = crate::api::playlists::follow_order(state, id, &items)
        .await
        .map_err(|e| anyhow!("{e}"))?;
    if added > 0 || moved {
        crate::sync::stamp_playlist(state, id)
            .await
            .map_err(|e| anyhow!("{e}"))?;
    }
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
    sight: &Sight,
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
        let (mut items, missing, repeats) = entries(
            base,
            &format!("/playlists/{key}/items"),
            token,
            client_id,
            keys,
        )
        .await?;
        let before = items.len();
        items.retain(|item| sight.sees(user, *item));
        let hidden = (before - items.len()) as i64;
        // A playlist only holds leaves (tracks, episodes, movies): each one missed is one Lithium hasn't.
        for (what, n) in [
            ("playlist items missing", missing),
            ("playlist repeats", repeats),
            ("hidden", hidden),
        ] {
            if n > 0 {
                *result.counts.entry(what.into()).or_default() += n;
            }
        }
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
        // A collection of shows holds no leaves: its entries aren't counted as missed.
        let (items, _, _) = entries(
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
    sight: &Sight,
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
        if !sight.sees(*user, *item) {
            continue;
        }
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
    fn rescans_a_folder_in_its_library_or_every_library_of_its_kind() {
        let sections = [
            json!({ "key": "1", "type": "movie", "Location": [{ "path": "/media/Movies/" }] }),
            json!({ "key": "2", "type": "movie", "Location": [{ "path": "/media/Movies2" }] }),
            json!({ "key": "3", "type": "show", "Location": [{ "path": "/media/Shows" }] }),
            json!({ "key": 4, "type": "show", "Location": [{ "path": "/other/Shows" }] }),
            json!({ "key": "5", "type": "artist", "Location": [{ "path": "/media/Music" }] }),
        ];
        let matrix = PathBuf::from("/media/Movies/The Matrix (1999)");
        // A trailing slash is the same folder; Movies2 isn't inside Movies.
        assert_eq!(
            rescans(&sections, "movie", &[matrix.clone(), matrix.clone()]),
            [("1".into(), Some("/media/Movies/The Matrix (1999)".into()))]
        );
        assert_eq!(
            rescans(
                &sections,
                "movie",
                &[PathBuf::from("/media/Movies2/Heat (1995)")]
            ),
            [("2".into(), Some("/media/Movies2/Heat (1995)".into()))]
        );
        // Plex sees other paths: every show library, in full, once.
        let elsewhere = [
            PathBuf::from("/data/tv/Dark/Season 1"),
            PathBuf::from("/data/tv/Dark/Season 2"),
        ];
        assert_eq!(
            rescans(&sections, "show", &elsewhere),
            [("3".into(), None), ("4".into(), None)]
        );
        assert_eq!(
            rescans(&sections, "album", &[PathBuf::from("/x/Discovery")]),
            [("5".into(), None)]
        );
        assert!(rescans(&sections, "other", &[PathBuf::from("/x")]).is_empty());
    }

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
    fn the_index_matches_by_id_then_by_title_and_year() {
        let mut index = Index::default();
        index
            .by_id
            .insert(("movie".into(), "tmdb", "603".into()), 1);
        index
            .by_title
            .insert(("movie".into(), normal("Heat"), Some(1995)), 2);
        index
            .tracks
            .insert("Daft Punk", "Discovery", "One More Time", 3);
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
