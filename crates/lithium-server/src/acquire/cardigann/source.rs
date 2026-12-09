//! The definitions source the admin sets (none by default): a folder of definitions, listed and
//! fetched into `indexer_definitions`, refreshed daily. Forms:
//! - a GitHub folder link (`https://github.com/o/r/tree/<ref>/<path>`), listed with one API call;
//! - any URL answering a listing in GitHub's contents format (`[{name, sha, download_url}]`);
//! - one definition's URL (ending in `.yml`);
//! - a folder on the server (an absolute path).
//!
//! Files are kept by their sha: a refresh downloads only what changed.

use std::collections::{HashMap, HashSet};
use std::time::Duration;

use anyhow::{Context as _, Result, anyhow, bail};
use serde::Deserialize;
use sqlx::SqlitePool;
use tracing::{info, warn};

use super::definition::Definition;
use crate::AppState;
use crate::auth::NOW;
use crate::library::artwork::sha256;
use crate::metadata::{set_setting, setting};

pub const SETTING_SOURCE: &str = "indexer_definitions_source";
pub const SETTING_REFRESHED: &str = "indexer_definitions_refreshed_at";
pub const SETTING_ERROR: &str = "indexer_definitions_error";
const EVERY: Duration = Duration::from_secs(24 * 3600);
const MAX_FILE: usize = 512 * 1024;
const MAX_FILES: usize = 2000;

#[derive(Debug, Deserialize)]
struct Listed {
    name: String,
    sha: Option<String>,
    download_url: Option<String>,
}

/// A file to read: its name, sha, and where its text comes from.
enum Origin {
    Url(String),
    Path(std::path::PathBuf),
}

/// The GitHub API listing for a GitHub folder link; other links as they are.
pub fn listing_url(source: &str) -> String {
    let source = source.trim();
    if let Some(path) = source
        .trim_end_matches('/')
        .strip_prefix("https://github.com/")
    {
        let parts: Vec<&str> = path.splitn(5, '/').collect();
        if let [owner, repo, "tree", reference, folder] = parts.as_slice() {
            return format!(
                "https://api.github.com/repos/{owner}/{repo}/contents/{folder}?ref={reference}"
            );
        }
        if let [owner, repo, "tree", reference] = parts.as_slice() {
            return format!("https://api.github.com/repos/{owner}/{repo}/contents?ref={reference}");
        }
    }
    source.to_owned()
}

/// Checks a source the admin entered.
pub fn validate(source: &str) -> Result<(), String> {
    let source = source.trim();
    if source.starts_with('/') {
        return Ok(());
    }
    match reqwest::Url::parse(source) {
        Ok(url) if matches!(url.scheme(), "http" | "https") => Ok(()),
        _ => Err(
            "the definitions source must be a link (http or https) or a folder on the server"
                .into(),
        ),
    }
}

async fn fetch_text(client: &reqwest::Client, url: &str) -> Result<String> {
    let response = client
        .get(url)
        .header(
            reqwest::header::ACCEPT,
            "application/vnd.github+json, application/json, text/yaml, */*",
        )
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .with_context(|| format!("cannot reach {url}"))?;
    let status = response.status();
    if !status.is_success() {
        bail!("{url} answered {status}");
    }
    let bytes = response.bytes().await.context("no answer body")?;
    if bytes.len() > MAX_FILE * 8 {
        bail!("{url} is too large");
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// The files of a source: (name, sha, origin).
async fn list(client: &reqwest::Client, source: &str) -> Result<Vec<(String, String, Origin)>> {
    let source = source.trim();
    if source.starts_with('/') {
        let mut files = Vec::new();
        for entry in
            std::fs::read_dir(source).with_context(|| format!("cannot read the folder {source}"))?
        {
            let path = entry?.path();
            if path.extension().is_some_and(|e| e == "yml" || e == "yaml") {
                let bytes = std::fs::read(&path)?;
                let sha = sha256(&bytes);
                files.push((
                    path.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                    sha,
                    Origin::Path(path),
                ));
            }
        }
        return Ok(files);
    }
    if source.ends_with(".yml") || source.ends_with(".yaml") {
        // One definition: its sha is its text's, known once fetched.
        return Ok(vec![(
            source.rsplit('/').next().unwrap_or(source).to_owned(),
            String::new(),
            Origin::Url(source.to_owned()),
        )]);
    }
    let body = fetch_text(client, &listing_url(source)).await?;
    let listed: Vec<Listed> = serde_json::from_str(&body)
        .map_err(|_| anyhow!("the definitions source didn't answer with a list of files"))?;
    Ok(listed
        .into_iter()
        .filter(|f| f.name.ends_with(".yml") || f.name.ends_with(".yaml"))
        .filter_map(|f| {
            Some((
                f.name,
                f.sha.unwrap_or_default(),
                Origin::Url(f.download_url?),
            ))
        })
        .take(MAX_FILES)
        .collect())
}

/// Fetches the source's definitions into the catalog: changed files only, removed ones dropped.
/// Added sites move to a newer version of their definition when it still runs.
pub async fn refresh(state: &AppState) -> Result<usize> {
    let db = &state.db;
    let Some(source) = setting(db, SETTING_SOURCE).await? else {
        sqlx::query("DELETE FROM indexer_definitions")
            .execute(db)
            .await?;
        return Ok(0);
    };
    let result = refresh_from(db, &state.metadata.http.client, &source).await;
    match &result {
        Ok(n) => {
            set_setting(db, SETTING_ERROR, None).await?;
            info!(definitions = n, "indexer definitions refreshed");
        }
        Err(e) => {
            set_setting(db, SETTING_ERROR, Some(&format!("{e:#}"))).await?;
            warn!(error = %format!("{e:#}"), "indexer definitions not refreshed");
        }
    }
    let now: String = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {NOW}")))
        .fetch_one(db)
        .await?;
    set_setting(db, SETTING_REFRESHED, Some(&now)).await?;
    result
}

async fn refresh_from(db: &SqlitePool, client: &reqwest::Client, source: &str) -> Result<usize> {
    let files = list(client, source).await?;
    let known: HashMap<String, String> = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT sha, id FROM indexer_definitions WHERE sha IS NOT NULL",
    )
    .fetch_all(db)
    .await?
    .into_iter()
    .filter_map(|(sha, id)| Some((sha, id?)))
    .collect();
    let mut keep: HashSet<String> = HashSet::new();
    let mut changed: Vec<String> = Vec::new();
    let mut tasks = tokio::task::JoinSet::new();
    let limit = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
    for (name, sha, origin) in files {
        if !sha.is_empty()
            && let Some(id) = known.get(&sha)
        {
            keep.insert(id.clone());
            continue;
        }
        let client = client.clone();
        let limit = limit.clone();
        tasks.spawn(async move {
            let _permit = limit.acquire_owned().await;
            let text = match origin {
                Origin::Url(url) => fetch_text(&client, &url).await,
                Origin::Path(path) => std::fs::read_to_string(&path).map_err(anyhow::Error::from),
            };
            (name, sha, text)
        });
    }
    while let Some(done) = tasks.join_next().await {
        let Ok((name, sha, text)) = done else {
            continue;
        };
        let text = match text {
            Ok(t) if t.len() <= MAX_FILE => t,
            Ok(_) => {
                warn!(file = name, "definition too large: skipped");
                continue;
            }
            Err(e) => {
                warn!(file = name, error = %format!("{e:#}"), "definition not fetched");
                continue;
            }
        };
        let definition = match Definition::parse(&text) {
            Ok(d) => d,
            Err(e) => {
                warn!(file = name, error = %format!("{e:#}"), "not a definition: skipped");
                continue;
            }
        };
        let sha = if sha.is_empty() {
            sha256(text.as_bytes())
        } else {
            sha
        };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO indexer_definitions (id, sha, yaml, name, description, language, type, unsupported, fetched_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, {NOW})
             ON CONFLICT (id) DO UPDATE SET sha = excluded.sha, yaml = excluded.yaml, name = excluded.name,
                description = excluded.description, language = excluded.language, type = excluded.type,
                unsupported = excluded.unsupported, fetched_at = excluded.fetched_at"
        )))
        .bind(&definition.id)
        .bind(&sha)
        .bind(&text)
        .bind(&definition.name)
        .bind(&definition.description)
        .bind(&definition.language)
        .bind(&definition.kind)
        .bind(definition.unsupported())
        .execute(db)
        .await?;
        keep.insert(definition.id.clone());
        changed.push(definition.id);
    }
    // Definitions the source no longer has leave the catalog; sites added from them keep theirs.
    let ids: Vec<String> = sqlx::query_scalar("SELECT id FROM indexer_definitions")
        .fetch_all(db)
        .await?;
    for id in ids.into_iter().filter(|id| !keep.contains(id)) {
        sqlx::query("DELETE FROM indexer_definitions WHERE id = ?")
            .bind(id)
            .execute(db)
            .await?;
    }
    for id in &changed {
        update_sites(db, id).await?;
    }
    Ok(keep.len())
}

/// Added sites take the catalog's version of their definition, unless it can't run.
async fn update_sites(db: &SqlitePool, id: &str) -> Result<()> {
    let Some((yaml, unsupported)) = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT yaml, unsupported FROM indexer_definitions WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(db)
    .await?
    else {
        return Ok(());
    };
    match unsupported {
        None => {
            sqlx::query("UPDATE indexers SET definition = ? WHERE kind = 'cardigann' AND definition_id = ? AND definition IS NOT ?")
                .bind(&yaml)
                .bind(id)
                .bind(&yaml)
                .execute(db)
                .await?;
        }
        Some(reason) => {
            sqlx::query("UPDATE indexers SET last_error = ? WHERE kind = 'cardigann' AND definition_id = ? AND definition IS NOT ?")
                .bind(format!("the source's new version of this site can't run ({reason}): the previous one is kept"))
                .bind(id)
                .bind(&yaml)
                .execute(db)
                .await?;
        }
    }
    Ok(())
}

static REFRESHING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether a refresh is running.
pub fn refreshing() -> bool {
    REFRESHING.load(std::sync::atomic::Ordering::Relaxed)
}

/// Starts a refresh unless one is running.
pub fn refresh_in_background(state: &AppState) {
    if REFRESHING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let state = state.clone();
    tokio::spawn(async move {
        let _ = refresh(&state).await;
        REFRESHING.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

/// Judges the stored definitions again with this engine: a definition that couldn't run may now
/// (or the reverse), though its file didn't change. Returns how many changed.
pub async fn recheck(db: &SqlitePool) -> Result<usize> {
    let rows: Vec<(String, String, Option<String>)> =
        sqlx::query_as("SELECT id, yaml, unsupported FROM indexer_definitions")
            .fetch_all(db)
            .await?;
    let mut changed = 0;
    for (id, yaml, before) in rows {
        let Ok(definition) = Definition::parse(&yaml) else {
            continue;
        };
        let now = definition.unsupported();
        if now != before {
            sqlx::query("UPDATE indexer_definitions SET unsupported = ? WHERE id = ?")
                .bind(&now)
                .bind(&id)
                .execute(db)
                .await?;
            update_sites(db, &id).await?;
            changed += 1;
        }
    }
    Ok(changed)
}

/// On start, judges the definitions again (this engine may run more of them); refreshes when the
/// last refresh is a day old, then daily.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        match recheck(&state.db).await {
            Ok(0) => {}
            Ok(n) => info!(definitions = n, "indexer definitions judged again"),
            Err(e) => warn!(error = %format!("{e:#}"), "indexer definitions not judged again"),
        }
        let mut every = tokio::time::interval(Duration::from_secs(3600));
        loop {
            every.tick().await;
            let due = async {
                let source = setting(&state.db, SETTING_SOURCE).await?;
                let last = setting(&state.db, SETTING_REFRESHED).await?;
                let age: Option<f64> = match last {
                    Some(at) => {
                        sqlx::query_scalar("SELECT (julianday('now') - julianday(?)) * 86400")
                            .bind(at)
                            .fetch_one(&state.db)
                            .await?
                    }
                    None => None,
                };
                anyhow::Ok(source.is_some() && age.is_none_or(|a| a >= EVERY.as_secs_f64()))
            }
            .await;
            if matches!(due, Ok(true)) {
                refresh_in_background(&state);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_folder_links() {
        assert_eq!(
            listing_url("https://github.com/someone/defs/tree/main/sites/"),
            "https://api.github.com/repos/someone/defs/contents/sites?ref=main"
        );
        assert_eq!(
            listing_url("https://github.com/someone/defs/tree/v2"),
            "https://api.github.com/repos/someone/defs/contents?ref=v2"
        );
        assert_eq!(
            listing_url("https://defs.example/list.json"),
            "https://defs.example/list.json"
        );
        assert!(validate("/srv/definitions").is_ok());
        assert!(validate("ftp://x").is_err());
        assert!(validate("not a link").is_err());
    }
}
