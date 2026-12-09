//! Downloading media: a person who may download asks for a link to a title (its original file)
//! or a collection (a show, season, artist or album: one ZIP of what they can see); the link
//! authorizes itself for 10 minutes, so any app can hand it to the browser.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::Json;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use tracing::warn;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::visible_item;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};
use crate::library::{ItemKind, age_filter};

/// How long a link may be opened after it was given.
const LINK_LIFETIME: Duration = Duration::from_secs(10 * 60);
/// How long an offline link may be opened: a large file over a slow network (resumed by byte
/// ranges on the same link); each manifest gives fresh ones.
const OFFLINE_LIFETIME: Duration = Duration::from_secs(24 * 60 * 60);

struct LinkFile {
    /// Its path in the archive (several files) or its download name (one file).
    name: String,
    /// The file: a local path or a share URL.
    path: String,
}

struct Link {
    name: String,
    files: Vec<LinkFile>,
    expires: Instant,
}

/// Download links given in the last 10 minutes, by token.
pub struct Links {
    links: Mutex<HashMap<String, Link>>,
    lifetime: Duration,
}

impl Default for Links {
    fn default() -> Self {
        Self::with_lifetime(LINK_LIFETIME)
    }
}

impl Links {
    /// Links that work for `lifetime` (10 minutes on a server; less in tests).
    pub fn with_lifetime(lifetime: Duration) -> Self {
        Self {
            links: Mutex::default(),
            lifetime,
        }
    }

    fn add(&self, link: Link) -> String {
        let token = crate::auth::random_secret("");
        let mut links = self.links.lock().expect("links lock");
        let now = Instant::now();
        links.retain(|_, l| l.expires > now);
        links.insert(token.clone(), link);
        token
    }

    /// A link to one file for a device keeping it offline (see `api::offline`).
    pub(crate) fn offline(&self, name: String, path: String) -> String {
        self.add(Link {
            name: name.clone(),
            files: vec![LinkFile { name, path }],
            expires: Instant::now() + OFFLINE_LIFETIME,
        })
    }

    /// A link to one file (a server backup), for 10 minutes.
    pub(crate) fn file(&self, name: String, path: String) -> String {
        self.add(Link {
            name: name.clone(),
            files: vec![LinkFile { name, path }],
            expires: Instant::now() + self.lifetime,
        })
    }

    /// The link's name and files, while it's valid.
    fn get(&self, token: &str) -> Option<(String, Vec<(String, String)>)> {
        let links = self.links.lock().expect("links lock");
        let link = links.get(token).filter(|l| l.expires > Instant::now())?;
        Some((
            link.name.clone(),
            link.files
                .iter()
                .map(|f| (f.name.clone(), f.path.clone()))
                .collect(),
        ))
    }
}

/// A download, ready to open.
#[derive(Debug, Serialize, ToSchema)]
pub struct DownloadLink {
    /// Opens the download, without other sign-in, for 10 minutes.
    pub url: String,
    /// The file's name, or the collection's with `.zip`.
    pub name: String,
    /// Total bytes.
    pub size: i64,
    /// How many files.
    pub files: i64,
}

/// What downloads as an archive: the collections of titles.
fn collection(kind: ItemKind) -> bool {
    matches!(
        kind,
        ItemKind::Show | ItemKind::Season | ItemKind::Artist | ItemKind::Album
    )
}

#[derive(sqlx::FromRow)]
struct Row {
    parent_kind: Option<ItemKind>,
    parent_title: Option<String>,
    parent_index: Option<i64>,
    path: String,
    size: i64,
}

fn file_name(path: &str) -> String {
    path.rsplit(['/', '\\']).next().unwrap_or(path).to_owned()
}

/// A season's folder name: `Season 01`, `Specials`.
fn season_folder(index: Option<i64>, title: &str) -> String {
    match index {
        Some(0) => "Specials".into(),
        Some(n) => format!("Season {n:02}"),
        None => title.to_owned(),
    }
}

/// Gives a link to download item `id` (one file, or a ZIP of a show, season, artist or album:
/// the titles the caller can see).
#[utoipa::path(
    post,
    path = "/items/{id}/download",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses(
        (status = 200, body = DownloadLink),
        (status = 403, description = "Downloads are off for this person, library or server", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn link(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<DownloadLink>, ApiError> {
    if !current.user.can_download {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "Downloads are off for you on this server.".into(),
        ));
    }
    let item = visible_item(&state, &current, id).await?;
    let library_allows: bool =
        sqlx::query_scalar("SELECT allow_downloads FROM libraries WHERE id = ?")
            .bind(item.library_id)
            .fetch_optional(&state.db)
            .await?
            .unwrap_or(false);
    if !library_allows {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "Downloads are off for this library.".into(),
        ));
    }
    let age = age_filter("i", current.user.max_age);
    let rows: Vec<Row> = if collection(item.kind) {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "WITH RECURSIVE tree(id) AS (
                 SELECT id FROM items WHERE id = ?
                 UNION ALL SELECT i.id FROM items i JOIN tree t ON i.parent_id = t.id)
             SELECT i.kind, i.title, i.index_number, p.kind AS parent_kind, p.title AS parent_title,
                    p.index_number AS parent_index, f.path, f.size
             FROM tree t JOIN items i ON i.id = t.id
             LEFT JOIN items p ON p.id = i.parent_id
             JOIN media_files f ON f.id = (SELECT g.id FROM media_files g WHERE g.item_id = i.id ORDER BY g.path LIMIT 1)
             WHERE i.kind IN ('movie', 'episode', 'track', 'video') AND {age}
             ORDER BY coalesce(p.index_number, 0), p.sort_title, coalesce(i.index_number, 0), i.sort_title"
        )))
        .bind(item.id)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query_as(
            "SELECT i.kind, i.title, i.index_number, NULL AS parent_kind, NULL AS parent_title,
                    NULL AS parent_index, f.path, f.size
             FROM items i JOIN media_files f ON f.item_id = i.id
             WHERE i.id = ? ORDER BY f.path LIMIT 1",
        )
        .bind(item.id)
        .fetch_all(&state.db)
        .await?
    };
    if rows.is_empty() {
        // Nothing stored on disk (a title streamed from torrents): there's no file to give.
        return Err(ApiError::Rejected(
            StatusCode::NOT_FOUND,
            "This title has no file stored on the server to download.".into(),
        ));
    }
    let size = rows.iter().map(|r| r.size).sum();
    let count = rows.len() as i64;
    let (name, files) = if collection(item.kind) {
        // A season's archive is named after its show too.
        let root = match item.kind {
            ItemKind::Season => {
                let show: Option<String> =
                    sqlx::query_scalar("SELECT title FROM items WHERE id = ?")
                        .bind(item.parent_id)
                        .fetch_optional(&state.db)
                        .await?;
                show.map_or_else(|| item.title.clone(), |s| format!("{s} - {}", item.title))
            }
            _ => item.title.clone(),
        };
        let paths: Vec<Vec<String>> = rows
            .iter()
            .map(|r| {
                let mut parts = vec![root.clone()];
                // Episodes of a show go in their season's folder; tracks of an artist in their album's.
                let nested = matches!(item.kind, ItemKind::Show | ItemKind::Artist);
                if let (true, Some(kind), Some(title)) = (nested, r.parent_kind, &r.parent_title) {
                    parts.push(match kind {
                        ItemKind::Season => season_folder(r.parent_index, title),
                        _ => title.clone(),
                    });
                }
                parts.push(file_name(&r.path));
                parts
            })
            .collect();
        let names = crate::zip::safe_names(&paths);
        let files = names
            .into_iter()
            .zip(rows)
            .map(|(name, r)| LinkFile { name, path: r.path })
            .collect();
        (
            format!("{}.zip", crate::zip::safe_names(&[vec![root]])[0]),
            files,
        )
    } else {
        let row = rows.into_iter().next().expect("one file");
        let name = crate::zip::safe_names(&[vec![file_name(&row.path)]]).remove(0);
        (
            name.clone(),
            vec![LinkFile {
                name,
                path: row.path,
            }],
        )
    };
    let token = state.media_downloads.add(Link {
        name: name.clone(),
        files,
        expires: Instant::now() + state.media_downloads.lifetime,
    });
    Ok(Json(DownloadLink {
        url: format!("/api/v1/download/{token}"),
        name,
        size,
        files: count,
    }))
}

/// `attachment` with the name: plain ASCII for old clients, and UTF-8 (RFC 5987).
fn attachment(name: &str) -> String {
    let ascii: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_graphic() && c != '"' && c != '\\' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let encoded: String = name
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect();
    format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}")
}

/// Opens a download link: the original file (with byte ranges), or a streamed ZIP.
#[utoipa::path(
    get,
    path = "/download/{token}",
    tag = "items",
    security(()),
    params(("token" = String, Path, description = "From the download link (authorizes the request)")),
    responses(
        (status = 200, description = "The file, or a ZIP of the files"),
        (status = 206, description = "Part of a file"),
        (status = 404, description = "Unknown or expired link", body = crate::error::Problem),
    )
)]
pub async fn download(
    State(state): State<AppState>,
    ApiPath(token): ApiPath<String>,
    request: Request,
) -> Result<Response, ApiError> {
    let (name, files) = state
        .media_downloads
        .get(&token)
        .ok_or(ApiError::NotFound)?;
    let disposition = attachment(&name);
    let mut response = if let [(_, path)] = files.as_slice() {
        crate::api::stream::serve_original(&state, Path::new(path), request).await?
    } else {
        zip_response(&state, files)
    };
    response.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        disposition.parse().map_err(anyhow::Error::from)?,
    );
    Ok(response)
}

/// The files as one ZIP, written as it's sent.
fn zip_response(state: &AppState, files: Vec<(String, String)>) -> Response {
    let (writer, reader) = tokio::io::duplex(256 * 1024);
    let state = state.clone();
    tokio::spawn(async move {
        let mut writer = writer;
        let names: Vec<String> = files.iter().map(|(name, _)| name.clone()).collect();
        let open = |i: usize| {
            let input = state.shares.input(&files[i].1);
            async move { open(&input).await }
        };
        if let Err(e) = crate::zip::write(&mut writer, &names, open).await {
            // The client sees a cut download (a closed browser lands here too).
            warn!(error = %e, "download archive stopped");
        }
    });
    (
        [(header::CONTENT_TYPE, "application/zip")],
        Body::from_stream(tokio_util::io::ReaderStream::new(reader)),
    )
        .into_response()
}

/// A file's bytes: from disk, or through the share loopback (an `http://127.0.0.1` URL).
async fn open(input: &str) -> std::io::Result<Box<dyn tokio::io::AsyncRead + Unpin + Send>> {
    use futures_util::TryStreamExt;
    if input.starts_with("http://127.0.0.1:") {
        let response = reqwest::get(input)
            .await
            .and_then(|r| r.error_for_status())
            .map_err(std::io::Error::other)?;
        let stream = response.bytes_stream().map_err(std::io::Error::other);
        return Ok(Box::new(tokio_util::io::StreamReader::new(stream)));
    }
    Ok(Box::new(tokio::fs::File::open(PathBuf::from(input)).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachment_names_work_in_every_browser() {
        assert_eq!(
            attachment("Amélie (2001).mkv"),
            "attachment; filename=\"Am_lie (2001).mkv\"; filename*=UTF-8''Am%C3%A9lie%20%282001%29.mkv"
        );
        assert!(attachment("a\"b.zip").starts_with("attachment; filename=\"a_b.zip\""));
        assert_eq!(season_folder(Some(3), "Season 3"), "Season 03");
        assert_eq!(season_folder(Some(0), "Specials"), "Specials");
    }
}
