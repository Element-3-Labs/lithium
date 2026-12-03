//! Pictures made ahead: once an item's artwork is known (found next to its media, embedded in
//! its tracks, or stored from a provider), its usual sizes are made in the background, so no
//! one waits for a resize. Items wait with `images_pending` set; libraries count them.

use tracing::warn;

use crate::AppState;

/// Poster widths the apps ask for: 48 and 160 px slots and grid tiles, at 1x and 2x.
const POSTER_WIDTHS: [u32; 5] = [96, 160, 240, 320, 480];
/// Backdrop widths: a full-width backdrop at 1x and 2x.
const BACKDROP_WIDTHS: [u32; 2] = [1280, 1920];

static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Wakes the worker: new artwork may be waiting.
pub fn request() {
    WAKE.notify_one();
}

pub fn spawn(state: AppState) {
    let mut events = state.events.subscribe();
    tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(message) => {
                    if let Ok(event) = serde_json::from_str::<serde_json::Value>(&message)
                        && ((event["type"] == "library.scan"
                            && event["data"]["state"] == "finished")
                            || event["type"] == "metadata.updated")
                    {
                        request();
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            }
        }
    });
    tokio::spawn(async move {
        loop {
            if let Err(e) = pass(&state).await {
                warn!(error = format!("{e:#}"), "pictures not made ahead");
            }
            WAKE.notified().await;
        }
    });
}

/// Makes the usual sizes (WebP, and the JPEG it's made from) of every waiting item's poster and
/// backdrop. Resumable: each item is cleared once done.
pub async fn pass(state: &AppState) -> anyhow::Result<()> {
    loop {
        let batch: Vec<(i64, i64, bool, bool)> = sqlx::query_as(
            "SELECT id, library_id,
                    coalesce(local_poster, poster) IS NOT NULL,
                    coalesce(local_backdrop, backdrop) IS NOT NULL
               FROM items WHERE images_pending != 0 ORDER BY id LIMIT 20",
        )
        .fetch_all(&state.db)
        .await?;
        if batch.is_empty() {
            return Ok(());
        }
        let mut libraries = Vec::new();
        for (id, library_id, poster, backdrop) in batch {
            let sizes = POSTER_WIDTHS
                .iter()
                .filter(|_| poster)
                .map(|w| ("poster", *w))
                .chain(
                    BACKDROP_WIDTHS
                        .iter()
                        .filter(|_| backdrop)
                        .map(|w| ("backdrop", *w)),
                );
            for (kind, width) in sizes {
                // Made as a side effect; a picture that can't be read is skipped, not retried.
                if let Err(e) =
                    crate::api::items::image_file(state, id, kind, Some(width), true).await
                {
                    warn!(item_id = id, kind, error = ?e, "cannot make picture");
                    break;
                }
            }
            sqlx::query("UPDATE items SET images_pending = 0 WHERE id = ?")
                .bind(id)
                .execute(&state.db)
                .await?;
            if !libraries.contains(&library_id) {
                libraries.push(library_id);
            }
        }
        for library_id in libraries {
            let remaining: i64 = sqlx::query_scalar(
                "SELECT count(*) FROM items WHERE library_id = ? AND images_pending != 0",
            )
            .bind(library_id)
            .fetch_one(&state.db)
            .await?;
            state.events.publish(
                "pictures.progress",
                serde_json::json!({ "library_id": library_id, "remaining": remaining }),
            );
        }
    }
}
