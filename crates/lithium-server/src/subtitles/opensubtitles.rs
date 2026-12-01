//! OpenSubtitles REST API (<https://opensubtitles.stoplight.io>): search by file hash or ids, download.
//! Needs the owner's API key; an account raises the download quota.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;

use crate::metadata::{Http, setting};

pub const SETTING_KEY: &str = "opensubtitles_api_key";
pub const SETTING_USERNAME: &str = "opensubtitles_username";
pub const SETTING_PASSWORD: &str = "opensubtitles_password";
/// JSON list of ISO 639-2 codes fetched after imports.
pub const SETTING_LANGUAGES: &str = "subtitle_languages";

const USER_AGENT: &str = concat!("Lithium v", env!("CARGO_PKG_VERSION"));
/// Tokens last 24 hours; renewed a little before.
const TOKEN_LIFETIME: Duration = Duration::from_secs(23 * 3600);
const CHUNK: u64 = 64 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("subtitles need an OpenSubtitles API key: add one in Settings → Subtitles")]
    NoKey,
    #[error("OpenSubtitles refused the key or account; check them in Settings → Subtitles")]
    Refused,
    #[error("the OpenSubtitles download quota is used up for today: {0}")]
    Quota(String),
    #[error("OpenSubtitles can't be reached: {0}")]
    Unreachable(String),
}

pub struct Credentials {
    pub key: String,
    pub username: Option<String>,
    pub password: Option<String>,
}

pub async fn credentials(db: &SqlitePool) -> anyhow::Result<Option<Credentials>> {
    let Some(key) = setting(db, SETTING_KEY).await? else {
        return Ok(None);
    };
    Ok(Some(Credentials {
        key,
        username: setting(db, SETTING_USERNAME).await?,
        password: setting(db, SETTING_PASSWORD).await?,
    }))
}

/// OpenSubtitles' file hash: size plus the wrapping sum of the little-endian 64-bit words of the
/// first and last 64 KiB, as 16 hex digits.
pub fn hash(fs: &crate::share::Blocking, path: &Path) -> std::io::Result<String> {
    let size = fs.stat(path)?.size;
    let mut file = fs.open(path)?;
    let mut sum = size;
    let mut add = |file: &mut Box<dyn crate::share::ReadSeek>, from: u64| -> std::io::Result<()> {
        file.seek(SeekFrom::Start(from))?;
        let mut buf = Vec::with_capacity(CHUNK as usize);
        file.take(CHUNK).read_to_end(&mut buf)?;
        for word in buf.chunks(8) {
            let mut bytes = [0u8; 8];
            bytes[..word.len()].copy_from_slice(word);
            sum = sum.wrapping_add(u64::from_le_bytes(bytes));
        }
        Ok(())
    };
    add(&mut file, 0)?;
    add(&mut file, size.saturating_sub(CHUNK))?;
    Ok(format!("{sum:016x}"))
}

/// What to look for.
#[derive(Debug, Default, Clone)]
pub struct Query {
    pub hash: Option<String>,
    pub imdb: Option<String>,
    pub tmdb: Option<String>,
    /// Episodes: the show's ids, season and episode.
    pub parent_imdb: Option<String>,
    pub parent_tmdb: Option<String>,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub title: Option<String>,
    pub year: Option<i64>,
}

impl Query {
    fn has_ids(&self) -> bool {
        self.imdb.is_some()
            || self.tmdb.is_some()
            || self.parent_imdb.is_some()
            || self.parent_tmdb.is_some()
    }

    fn params(&self, language: &str, with_hash: bool) -> Vec<(&'static str, String)> {
        let digits = |id: &Option<String>| {
            id.as_ref().map(|i| {
                i.trim_start_matches("tt")
                    .trim_start_matches('0')
                    .to_owned()
            })
        };
        let mut params = vec![("languages", language.to_owned())];
        let mut push = |key, value: Option<String>| {
            if let Some(value) = value {
                params.push((key, value));
            }
        };
        if with_hash {
            push("moviehash", self.hash.clone());
        }
        push("imdb_id", digits(&self.imdb));
        push("tmdb_id", self.tmdb.clone());
        push("parent_imdb_id", digits(&self.parent_imdb));
        push("parent_tmdb_id", self.parent_tmdb.clone());
        push("season_number", self.season.map(|s| s.to_string()));
        push("episode_number", self.episode.map(|e| e.to_string()));
        if !self.has_ids() {
            push("query", self.title.clone());
            push("year", self.year.map(|y| y.to_string()));
        }
        params
    }
}

/// A subtitle found for a file.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Found {
    /// What to send back to download it.
    pub provider_file_id: String,
    /// ISO 639-2 code when known, else the provider's code.
    pub language: String,
    /// The release it was made for.
    pub release: String,
    pub hearing_impaired: bool,
    /// Only foreign dialogue and signs.
    pub forced: bool,
    pub downloads: i64,
    /// Made for exactly this file (same hash).
    pub exact: bool,
}

#[derive(Deserialize)]
struct SearchResponse {
    #[serde(default)]
    data: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    attributes: Attributes,
}

#[derive(Deserialize)]
struct Attributes {
    language: Option<String>,
    #[serde(default)]
    download_count: i64,
    #[serde(default)]
    hearing_impaired: bool,
    #[serde(default)]
    foreign_parts_only: bool,
    release: Option<String>,
    #[serde(default)]
    moviehash_match: bool,
    #[serde(default)]
    files: Vec<FileRef>,
}

#[derive(Deserialize)]
struct FileRef {
    file_id: i64,
    file_name: Option<String>,
}

/// One cached login token for the configured account.
static TOKEN: Mutex<Option<(String, String, Instant)>> = Mutex::new(None);

/// Drops the cached login, after the account changed.
pub fn forget_token() {
    *TOKEN.lock().expect("token lock") = None;
}

fn request(
    http: &Http,
    creds: &Credentials,
    method: reqwest::Method,
    path: &str,
) -> reqwest::RequestBuilder {
    http.client
        .request(method, format!("{}{path}", http.urls.opensubtitles_api))
        .header("Api-Key", &creds.key)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .header(reqwest::header::ACCEPT, "application/json")
}

async fn send(builder: reqwest::RequestBuilder) -> Result<reqwest::Response, Error> {
    let response = builder
        .send()
        .await
        .map_err(|e| Error::Unreachable(e.to_string()))?;
    match response.status().as_u16() {
        200..=299 => Ok(response),
        401 | 403 => Err(Error::Refused),
        406 | 429 => Err(Error::Quota(
            response
                .text()
                .await
                .unwrap_or_default()
                .chars()
                .take(200)
                .collect(),
        )),
        status => Err(Error::Unreachable(format!("it answered {status}"))),
    }
}

/// A login token when an account is set (cached for 23 hours).
async fn token(http: &Http, creds: &Credentials) -> Result<Option<String>, Error> {
    let (Some(username), Some(password)) = (&creds.username, &creds.password) else {
        return Ok(None);
    };
    if let Some((user, token, at)) = TOKEN.lock().expect("token lock").clone()
        && &user == username
        && at.elapsed() < TOKEN_LIFETIME
    {
        return Ok(Some(token));
    }
    #[derive(Deserialize)]
    struct Login {
        token: String,
    }
    let login: Login = send(
        request(http, creds, reqwest::Method::POST, "/login")
            .json(&serde_json::json!({ "username": username, "password": password })),
    )
    .await?
    .json()
    .await
    .map_err(|e| Error::Unreachable(e.to_string()))?;
    *TOKEN.lock().expect("token lock") =
        Some((username.clone(), login.token.clone(), Instant::now()));
    Ok(Some(login.token))
}

async fn search_once(
    http: &Http,
    creds: &Credentials,
    params: &[(&'static str, String)],
) -> Result<Vec<Found>, Error> {
    let response: SearchResponse =
        send(request(http, creds, reqwest::Method::GET, "/subtitles").query(params))
            .await?
            .json()
            .await
            .map_err(|e| Error::Unreachable(e.to_string()))?;
    Ok(response
        .data
        .into_iter()
        .filter_map(|entry| {
            let a = entry.attributes;
            let file = a.files.into_iter().next()?;
            let code = a.language.unwrap_or_default();
            Some(Found {
                provider_file_id: file.file_id.to_string(),
                language: super::language(&code).map_or(code, str::to_owned),
                release: a.release.or(file.file_name).unwrap_or_default(),
                hearing_impaired: a.hearing_impaired,
                forced: a.foreign_parts_only,
                downloads: a.download_count,
                exact: a.moviehash_match,
            })
        })
        .collect())
}

/// Subtitles in `language` (ISO 639-2): by hash and ids first, then by ids or title alone.
/// Exact matches first, then the most downloaded.
pub async fn search(
    http: &Http,
    creds: &Credentials,
    query: &Query,
    language: &str,
) -> Result<Vec<Found>, Error> {
    let languages = super::provider_languages(language);
    let mut found = Vec::new();
    if query.hash.is_some() {
        found = search_once(http, creds, &query.params(&languages, true)).await?;
    }
    if found.is_empty() {
        found = search_once(http, creds, &query.params(&languages, false)).await?;
    }
    found.sort_by_key(|f| (std::cmp::Reverse(f.exact), std::cmp::Reverse(f.downloads)));
    Ok(found)
}

/// The subtitle file's bytes.
pub async fn download(http: &Http, creds: &Credentials, file_id: &str) -> Result<Vec<u8>, Error> {
    #[derive(Deserialize)]
    struct Link {
        link: String,
    }
    let file_id: i64 = file_id
        .parse()
        .map_err(|_| Error::Unreachable("bad subtitle id".into()))?;
    let mut builder = request(http, creds, reqwest::Method::POST, "/download")
        .json(&serde_json::json!({ "file_id": file_id }));
    if let Some(token) = token(http, creds).await? {
        builder = builder.bearer_auth(token);
    }
    let link: Link = send(builder)
        .await?
        .json()
        .await
        .map_err(|e| Error::Unreachable(e.to_string()))?;
    let bytes = send(
        http.client
            .get(&link.link)
            .header(reqwest::header::USER_AGENT, USER_AGENT),
    )
    .await?
    .bytes()
    .await
    .map_err(|e| Error::Unreachable(e.to_string()))?;
    Ok(bytes.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn hashes_follow_the_opensubtitles_formula() {
        let fs = crate::share::Blocking::local_only().await;
        let dir = tempfile::tempdir().unwrap();
        let zeros = dir.path().join("zeros");
        std::fs::write(&zeros, vec![0u8; 200_000]).unwrap();
        assert_eq!(hash(&fs, &zeros).unwrap(), format!("{:016x}", 200_000));

        // First word 1, last word 2: size + 1 + 2 (the two 64 KiB windows don't overlap).
        let mut bytes = vec![0u8; 200_000];
        bytes[0] = 1;
        bytes[200_000 - 8] = 2;
        let words = dir.path().join("words");
        std::fs::write(&words, bytes).unwrap();
        assert_eq!(hash(&fs, &words).unwrap(), format!("{:016x}", 200_003));

        // Smaller than 64 KiB: the whole file counts twice.
        let small = dir.path().join("small");
        std::fs::write(&small, [5u8, 0, 0, 0, 0, 0, 0, 0]).unwrap();
        assert_eq!(hash(&fs, &small).unwrap(), format!("{:016x}", 8 + 5 + 5));
    }

    #[test]
    fn queries_use_ids_or_the_title() {
        let movie = Query {
            hash: Some("abc".into()),
            imdb: Some("tt0133093".into()),
            title: Some("The Matrix".into()),
            ..Default::default()
        };
        let params = movie.params("en", true);
        assert!(params.contains(&("moviehash", "abc".into())));
        assert!(params.contains(&("imdb_id", "133093".into())));
        assert!(
            !params.iter().any(|(k, _)| *k == "query"),
            "ids win over the title"
        );
        assert!(
            !movie
                .params("en", false)
                .iter()
                .any(|(k, _)| *k == "moviehash")
        );

        let unknown = Query {
            title: Some("Home Video".into()),
            year: Some(2001),
            ..Default::default()
        };
        assert!(
            unknown
                .params("fr", false)
                .contains(&("query", "Home Video".into()))
        );
    }
}
