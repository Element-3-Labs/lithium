//! Where downloaded artwork (and written NFO files) live, per library, and the ledger of files
//! Lithium writes into library folders. Only files in the ledger, and only while their content
//! is unchanged, are ever replaced or removed.

use std::path::{Path, PathBuf};

use anyhow::Result;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use crate::share::Shares;
use utoipa::ToSchema;

use super::{ItemKind, parse};
use crate::auth::NOW;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum ArtworkStorage {
    /// The server's data folder.
    Cache,
    /// Next to the media files, with Kodi/Jellyfin names.
    Media,
    /// Not stored: fetched from the provider when shown.
    None,
}

/// A library's artwork settings.
#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Settings {
    pub library_id: i64,
    pub storage: ArtworkStorage,
    /// JPEG quality; `None` keeps originals.
    pub quality: Option<i64>,
    pub write_nfo: bool,
}

pub async fn settings_of_item(db: &SqlitePool, item_id: i64) -> Result<Settings> {
    Ok(sqlx::query_as(
        "SELECT l.id AS library_id, l.artwork_storage AS storage, l.artwork_quality AS quality,
                l.write_nfo AS write_nfo
         FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?",
    )
    .bind(item_id)
    .fetch_one(db)
    .await?)
}

/// Largest stored width: posters and covers, backdrops, episode thumbs.
pub fn max_width(item: ItemKind, image: &str) -> u32 {
    match (item, image) {
        (_, "backdrop") => 1920,
        (ItemKind::Episode, _) => 960,
        _ => 1000,
    }
}

/// Re-encodes as JPEG at `quality`, at most `max_width` wide (never upscaled).
pub fn compress(bytes: &[u8], max_width: u32, quality: u8) -> Result<Vec<u8>> {
    let image = image::load_from_memory(bytes)?;
    let image = if image.width() > max_width {
        let height = (u64::from(image.height()) * u64::from(max_width) / u64::from(image.width()))
            .max(1) as u32;
        image.resize_exact(max_width, height, image::imageops::FilterType::CatmullRom)
    } else {
        image
    };
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality)
        .encode_image(&image.to_rgb8())?;
    Ok(out)
}

pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Where an item's artwork and NFO go next to the media (Kodi/Jellyfin names).
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Targets {
    pub poster: Option<PathBuf>,
    pub backdrop: Option<PathBuf>,
    pub nfo: Option<PathBuf>,
}

/// Target paths for an item, from its first media file (or its descendants').
pub async fn targets(db: &SqlitePool, item_id: i64) -> Result<Targets> {
    let row: Option<(ItemKind, Option<i64>, i64, String)> = sqlx::query_as(
        "SELECT i.kind, i.index_number, i.library_id, f.path FROM items i
         JOIN media_files f ON f.item_id IN (
             SELECT d.id FROM items d LEFT JOIN items p ON p.id = d.parent_id
             WHERE d.id = i.id OR d.parent_id = i.id OR p.parent_id = i.id)
         WHERE i.id = ? ORDER BY f.path LIMIT 1",
    )
    .bind(item_id)
    .fetch_optional(db)
    .await?;
    let Some((kind, index, library_id, file)) = row else {
        return Ok(Targets::default());
    };
    let file = Path::new(&file);
    let (Some(dir), Some(stem)) = (
        file.parent(),
        file.file_stem().map(|s| s.to_string_lossy().into_owned()),
    ) else {
        return Ok(Targets::default());
    };
    let in_season = |dir: &Path| {
        dir.file_name()
            .is_some_and(|n| parse::is_season_folder(&n.to_string_lossy()))
    };
    let show_dir = |dir: &Path| {
        if in_season(dir) {
            dir.parent().unwrap_or(dir).to_path_buf()
        } else {
            dir.to_path_buf()
        }
    };
    Ok(match kind {
        ItemKind::Movie => {
            let prefix = format!("{}/", dir.to_string_lossy());
            let (movies,): (i64,) = sqlx::query_as(
                "SELECT count(DISTINCT f.item_id) FROM media_files f JOIN items i ON i.id = f.item_id
                 WHERE f.library_id = ? AND i.kind = 'movie' AND substr(f.path, 1, length(?2)) = ?2
                   AND instr(substr(f.path, length(?2) + 1), '/') = 0",
            )
            .bind(library_id)
            .bind(&prefix)
            .fetch_one(db)
            .await?;
            let (poster, fanart) = if movies == 1 {
                ("poster.jpg".to_owned(), "fanart.jpg".to_owned())
            } else {
                (format!("{stem}-poster.jpg"), format!("{stem}-fanart.jpg"))
            };
            Targets {
                poster: Some(dir.join(poster)),
                backdrop: Some(dir.join(fanart)),
                nfo: Some(dir.join(format!("{stem}.nfo"))),
            }
        }
        ItemKind::Show => {
            let show = show_dir(dir);
            Targets {
                poster: Some(show.join("poster.jpg")),
                backdrop: Some(show.join("fanart.jpg")),
                nfo: Some(show.join("tvshow.nfo")),
            }
        }
        ItemKind::Season => {
            let name = match index {
                Some(0) => "season-specials-poster.jpg".to_owned(),
                Some(n) => format!("season{n:02}-poster.jpg"),
                None => return Ok(Targets::default()),
            };
            Targets {
                poster: Some(show_dir(dir).join(name)),
                ..Targets::default()
            }
        }
        ItemKind::Episode => Targets {
            poster: Some(dir.join(format!("{stem}-thumb.jpg"))),
            nfo: Some(dir.join(format!("{stem}.nfo"))),
            ..Targets::default()
        },
        ItemKind::Album => Targets {
            poster: Some(dir.join("cover.jpg")),
            nfo: Some(dir.join("album.nfo")),
            ..Targets::default()
        },
        ItemKind::Artist => {
            let roots: Vec<String> =
                sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id = ?")
                    .bind(library_id)
                    .fetch_all(db)
                    .await?;
            match dir.parent() {
                Some(artist)
                    if !roots.iter().any(|r| Path::new(r) == artist)
                        && roots.iter().any(|r| artist.starts_with(r)) =>
                {
                    Targets {
                        poster: Some(artist.join("folder.jpg")),
                        backdrop: Some(artist.join("fanart.jpg")),
                        nfo: Some(artist.join("artist.nfo")),
                    }
                }
                _ => Targets::default(),
            }
        }
        ItemKind::Video => Targets {
            poster: Some(dir.join(format!("{stem}-poster.jpg"))),
            nfo: Some(dir.join(format!("{stem}.nfo"))),
            ..Targets::default()
        },
        ItemKind::Track | ItemKind::Station | ItemKind::Mix => Targets::default(),
    })
}

/// Whether `path` is a file Lithium wrote and nobody changed since.
pub async fn is_ours_unchanged(db: &SqlitePool, files: &Shares, path: &Path) -> Result<bool> {
    let hash: Option<String> =
        sqlx::query_scalar("SELECT sha256 FROM written_files WHERE path = ?")
            .bind(path.to_string_lossy())
            .fetch_optional(db)
            .await?;
    let Some(hash) = hash else { return Ok(false) };
    Ok(match files.read(&path.to_string_lossy(), 64 << 20).await {
        Ok(bytes) => sha256(&bytes) == hash,
        Err(_) => false,
    })
}

/// Writes `bytes` at `path` if nothing is there, or if what is there is ours and unchanged.
/// Returns `false` (and writes nothing) when the owner has a file there.
pub async fn write_ours(
    db: &SqlitePool,
    files: &Shares,
    path: &Path,
    library_id: i64,
    item_id: i64,
    kind: &str,
    bytes: &[u8],
) -> Result<bool> {
    let text = path.to_string_lossy();
    if files.exists(&text).await && !is_ours_unchanged(db, files, path).await? {
        return Ok(false);
    }
    // To a temporary name, then renamed into place: a failed write leaves the old file.
    files.write(&text, bytes).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO written_files (path, library_id, item_id, kind, sha256, written_at)
         VALUES (?, ?, ?, ?, ?, {NOW})
         ON CONFLICT (path) DO UPDATE SET item_id = excluded.item_id, sha256 = excluded.sha256,
                                          written_at = excluded.written_at"
    )))
    .bind(path.to_string_lossy())
    .bind(library_id)
    .bind(item_id)
    .bind(kind)
    .bind(sha256(bytes))
    .execute(db)
    .await?;
    Ok(true)
}

/// Removes a file Lithium wrote, if unchanged; an edited one stays (and becomes the owner's).
/// Either way it leaves the ledger. Returns whether it was removed.
pub async fn remove_ours(db: &SqlitePool, files: &Shares, path: &Path) -> Result<bool> {
    let removed = is_ours_unchanged(db, files, path).await?
        && files.remove(&path.to_string_lossy()).await.is_ok();
    sqlx::query("DELETE FROM written_files WHERE path = ?")
        .bind(path.to_string_lossy())
        .execute(db)
        .await?;
    Ok(removed)
}

/// Checks Lithium may write in every folder of a library (creates and deletes a probe file).
pub async fn check_writable(files: &Shares, folders: &[String]) -> Result<(), String> {
    for folder in folders {
        let probe = format!("{folder}/.lithium-write-check-{}", uuid::Uuid::new_v4());
        match files.write(&probe, b"").await {
            Ok(()) => {
                let _ = files.remove(&probe).await;
            }
            Err(e) => return Err(format!("Lithium can't write to {folder}: {e}")),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32) -> Vec<u8> {
        let image = image::RgbImage::from_fn(width, height, |x, y| {
            image::Rgb([(x % 256) as u8, (y % 256) as u8, 120])
        });
        let mut bytes = Vec::new();
        image::DynamicImage::ImageRgb8(image)
            .write_to(
                &mut std::io::Cursor::new(&mut bytes),
                image::ImageFormat::Png,
            )
            .unwrap();
        bytes
    }

    #[test]
    fn compression_caps_size_and_quality_matters() {
        // Provider originals are full-size, high-quality JPEGs.
        let source = compress(&png(2000, 3000), 2000, 100).unwrap();
        let high = compress(&source, 1000, 95).unwrap();
        let low = compress(&source, 1000, 70).unwrap();
        let decoded = image::load_from_memory(&high).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (1000, 1500));
        assert!(high.len() > low.len(), "{} vs {}", high.len(), low.len());
        assert!(
            high.len() < source.len(),
            "{} vs original {}",
            high.len(),
            source.len()
        );
        let small = compress(&png(300, 450), 1000, 85).unwrap();
        assert_eq!(
            image::load_from_memory(&small).unwrap().width(),
            300,
            "never upscaled"
        );
    }

    #[test]
    fn widths_per_image() {
        assert_eq!(max_width(ItemKind::Movie, "poster"), 1000);
        assert_eq!(max_width(ItemKind::Show, "backdrop"), 1920);
        assert_eq!(max_width(ItemKind::Episode, "poster"), 960);
    }
}
