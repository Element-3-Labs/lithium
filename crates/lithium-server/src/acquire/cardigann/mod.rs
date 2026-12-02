//! Sites run from Cardigann definitions (the YAML format Jackett and Prowlarr use): a generic
//! engine with no site knowledge. Definitions come from a source the admin sets; none ship here.

pub mod definition;
pub mod filters;
pub mod select;
pub mod site;
pub mod source;
pub mod template;

use anyhow::{Context as _, Result};
use sqlx::SqlitePool;

use self::definition::Definition;
use self::site::Site;
use crate::acquire::access;
use crate::acquire::torrents::{AddError, resolve_link};

/// The site behind indexer `id`, when it's one.
pub async fn load(db: &SqlitePool, id: i64) -> Result<Option<Site>> {
    let row: Option<(String, Option<String>, String)> = sqlx::query_as(
        "SELECT name, definition, settings FROM indexers WHERE id = ? AND kind = 'cardigann'",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;
    let Some((name, Some(yaml), settings)) = row else {
        return Ok(None);
    };
    let settings: serde_json::Map<String, serde_json::Value> =
        serde_json::from_str(&settings).unwrap_or_default();
    let definition = Definition::parse(&yaml)?;
    Site::new(id, &name, definition, &settings)
        .map(Some)
        .context("the site's settings are invalid")
}

/// A release's link, ready for the torrent engine: a site's download page is opened for the link
/// it names, and the indexer's credentials (a feed's, or a site's session) go to its host only.
pub async fn grab_link(
    db: &SqlitePool,
    indexer_id: Option<i64>,
    link: &str,
) -> Result<(String, Option<axum::body::Bytes>), AddError> {
    let solver = access::solver(db).await?;
    let site = match indexer_id {
        Some(id) => load(db, id).await?,
        None => None,
    };
    if let Some(site) = site {
        let link = site
            .resolve_download(solver.as_deref(), link)
            .await
            .map_err(|e| AddError::Invalid(format!("cannot fetch the torrent: {e:#}")))?;
        return resolve_link(&link, Some(&site.auth()), solver.as_deref()).await;
    }
    let auth = match indexer_id {
        Some(id) => access::Auth::load(db, id).await?,
        None => None,
    };
    resolve_link(link, auth.as_ref(), solver.as_deref()).await
}
