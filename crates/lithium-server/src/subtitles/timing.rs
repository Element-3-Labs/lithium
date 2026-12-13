//! A subtitle track's timing, shared by everyone on the server: an offset and a speed, applied
//! wherever the track is served.

use serde::Serialize;
use sqlx::SqlitePool;
use utoipa::ToSchema;

use super::External;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, ToSchema)]
pub struct Timing {
    /// Milliseconds; positive shows the cues later.
    pub offset_ms: i64,
    /// Cue times multiplied by this first (a release at another frame rate); 1 for most.
    pub speed: f64,
    pub source: Source,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// Matched to the voices by the server.
    Synced,
    /// Set by someone.
    Hand,
    /// Synced, but nothing lined up: no offset (and not tried again by itself).
    Unmatched,
}

impl Source {
    fn as_str(self) -> &'static str {
        match self {
            Source::Synced => "synced",
            Source::Hand => "hand",
            Source::Unmatched => "unmatched",
        }
    }
}

/// The stored key of a subtitle file: `d<id>` when downloaded, else `s<file name>` (next to the video).
pub fn external_key(external: &External) -> String {
    match external.downloaded {
        Some(id) => format!("d{id}"),
        None => format!(
            "s{}",
            external
                .path
                .file_name()
                .map(|n| n.to_string_lossy())
                .unwrap_or_default()
        ),
    }
}

/// The stored key of a subtitle stream inside the video.
pub fn embedded_key(stream: i64) -> String {
    format!("e{stream}")
}

pub async fn get(db: &SqlitePool, file_id: i64, track: &str) -> sqlx::Result<Option<Timing>> {
    let row: Option<(i64, f64, String)> = sqlx::query_as(
        "SELECT offset_ms, speed, source FROM subtitle_timing WHERE file_id = ? AND track = ?",
    )
    .bind(file_id)
    .bind(track)
    .fetch_optional(db)
    .await?;
    Ok(row.map(|(offset_ms, speed, source)| Timing {
        offset_ms,
        speed,
        source: match source.as_str() {
            "synced" => Source::Synced,
            "unmatched" => Source::Unmatched,
            _ => Source::Hand,
        },
    }))
}

pub async fn set(db: &SqlitePool, file_id: i64, track: &str, timing: Timing) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO subtitle_timing (file_id, track, offset_ms, speed, source) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (file_id, track) DO UPDATE SET offset_ms = excluded.offset_ms, speed = excluded.speed,
           source = excluded.source, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')",
    )
    .bind(file_id)
    .bind(track)
    .bind(timing.offset_ms)
    .bind(timing.speed)
    .bind(timing.source.as_str())
    .execute(db)
    .await?;
    Ok(())
}

pub async fn clear(db: &SqlitePool, file_id: i64, track: &str) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM subtitle_timing WHERE file_id = ? AND track = ?")
        .bind(file_id)
        .bind(track)
        .execute(db)
        .await?;
    Ok(())
}
