//! Monitored artists: once a day, their albums missing from the library and the wanted list are
//! added to it (all of them, or those released since the artist was added) and searched.

use anyhow::Result;
use tracing::warn;

use super::monitor::Job;
use crate::AppState;
use crate::auth::NOW;
use crate::error::ApiError;
use crate::metadata::musicbrainz;

/// Artists not checked for a day: SQL for their rows.
const DUE: &str = "SELECT id, library_id, mbid, quality_profile_id, monitor, added_at FROM monitored_artists
     WHERE checked_at IS NULL OR checked_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day') ORDER BY id";

/// Checks the artists due: the number of albums added to the wanted list.
pub async fn check(state: &AppState) -> Result<usize> {
    let due: Vec<(i64, i64, String, Option<i64>, String, String)> =
        sqlx::query_as(DUE).fetch_all(&state.db).await?;
    let mut added = 0;
    for (id, library_id, mbid, profile, monitor, added_at) in due {
        let albums = match musicbrainz::artist_albums(&state.metadata.http, &mbid).await {
            Ok(albums) => albums,
            Err(e) => {
                // Tried again on the next round.
                warn!(
                    artist = mbid,
                    error = format!("{e:#}"),
                    "artist's albums not fetched"
                );
                continue;
            }
        };
        for album in albums
            .iter()
            .filter(|a| wanted_from(a.air_date.as_deref(), &monitor, &added_at))
        {
            let in_library: Option<i64> = sqlx::query_scalar(
                "SELECT id FROM items WHERE kind = 'album' AND json_extract(external_ids, '$.musicbrainz') = ?",
            )
            .bind(&album.provider_id)
            .fetch_optional(&state.db)
            .await?;
            if in_library.is_some() {
                continue;
            }
            match crate::api::wanted::create_entry(
                state,
                "album",
                &album.provider_id,
                library_id,
                "all",
                profile,
            )
            .await
            {
                Ok(entry) => {
                    added += 1;
                    state.monitor.request(state, Job::Entry(entry));
                }
                Err(ApiError::Conflict(_)) => {}
                Err(e) => warn!(album = album.provider_id, error = %e, "album not added"),
            }
        }
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE monitored_artists SET checked_at = {NOW} WHERE id = ?"
        )))
        .bind(id)
        .execute(&state.db)
        .await?;
    }
    Ok(added)
}

/// Whether an album released on `date` is wanted: always with `all`; with `future`, when it came
/// out on or after the day the artist was added (an album with no date isn't).
fn wanted_from(date: Option<&str>, monitor: &str, added_at: &str) -> bool {
    monitor == "all" || date.is_some_and(|d| d >= &added_at[..added_at.len().min(10)])
}

#[cfg(test)]
mod tests {
    use super::wanted_from;

    #[test]
    fn future_takes_albums_from_the_day_added() {
        let added = "2026-12-05T10:00:00Z";
        assert!(wanted_from(Some("2026-12-05"), "future", added));
        assert!(wanted_from(Some("2027-01"), "future", added));
        assert!(!wanted_from(Some("2026-12-04"), "future", added));
        assert!(!wanted_from(None, "future", added));
        assert!(wanted_from(None, "all", added));
    }
}
