//! Pictures made ahead: once an item's artwork is known (found next to its media, embedded in
//! its tracks, or stored from a provider), its usual sizes are made in the background, so no
//! one waits for a resize. Items wait with `images_pending` set; libraries count them.
//! Each picture's ThumbHash (what the apps draw until it has loaded) is made here too, or when a
//! picture the server doesn't store is first served.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use tracing::warn;

use crate::AppState;

/// Poster widths the apps ask for: 48 and 160 px slots and grid tiles, at 1x and 2x.
const POSTER_WIDTHS: [u32; 5] = [96, 160, 240, 320, 480];
/// Backdrop widths: a full-width backdrop at 1x and 2x.
const BACKDROP_WIDTHS: [u32; 2] = [1280, 1920];

static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Its job on the Jobs page.
const JOB: &str = "pictures";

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
        // Anything with a poster but no colours, whatever left it so (a share out of reach, an
        // older version), is done again at each start.
        if let Err(e) = queue_missing_colors(&state).await {
            warn!(error = format!("{e:#}"), "missing colours not queued");
        }
        loop {
            if let Err(e) = pass(&state).await {
                warn!(error = format!("{e:#}"), "pictures not made ahead");
            }
            WAKE.notified().await;
        }
    });
}

/// Queues every item with a poster but no colours (its page and hover tint come from them).
pub async fn queue_missing_colors(state: &AppState) -> anyhow::Result<()> {
    sqlx::query(
        "UPDATE items SET images_pending = 1
          WHERE images_pending = 0 AND colors IS NULL AND kind != 'episode'
            AND coalesce(local_poster, poster) IS NOT NULL",
    )
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Makes the usual sizes (WebP, and the JPEG it's made from) of every waiting item's poster and
/// backdrop, their hashes, and its colours when it has none. Resumable: each item is cleared once done.
pub async fn pass(state: &AppState) -> anyhow::Result<()> {
    loop {
        let left: i64 = sqlx::query_scalar("SELECT count(*) FROM items WHERE images_pending != 0")
            .fetch_one(&state.db)
            .await?;
        if left == 0 {
            state.jobs.finish(JOB, "done");
        } else {
            state
                .jobs
                .start(JOB, "Making pictures", left, &[crate::jobs::Control::Pause]);
            state.jobs.hold(JOB).await;
        }
        let batch: Vec<(i64, i64, bool, bool, bool)> = sqlx::query_as(
            "SELECT id, library_id,
                    coalesce(local_poster, poster) IS NOT NULL,
                    coalesce(local_backdrop, backdrop) IS NOT NULL,
                    colors IS NULL
               FROM items WHERE images_pending != 0 ORDER BY id LIMIT 20",
        )
        .fetch_all(&state.db)
        .await?;
        if batch.is_empty() {
            return Ok(());
        }
        let mut libraries = Vec::new();
        for (id, library_id, poster, backdrop, no_colors) in batch {
            if poster && no_colors {
                colors(state, id).await;
            }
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
                match crate::api::items::image_file(state, id, kind, Some(width), true).await {
                    // The smallest of each is plenty for its hash.
                    Ok(Some((bytes, _)))
                        if width == POSTER_WIDTHS[0] || width == BACKDROP_WIDTHS[0] =>
                    {
                        save_hash(state, id, kind, bytes).await;
                    }
                    Ok(_) => {}
                    Err(e) => {
                        warn!(item_id = id, kind, error = ?e, "cannot make picture");
                        break;
                    }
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

/// The item's colours, from a small copy of its poster (the same whether on a share or a disk).
async fn colors(state: &AppState, id: i64) {
    let made = match crate::api::items::image_file(state, id, "poster", Some(160), false).await {
        Ok(Some((bytes, _))) => {
            tokio::task::spawn_blocking(move || crate::metadata::palette::from_bytes(&bytes))
                .await
                .map_err(anyhow::Error::from)
                .and_then(|p| p)
                .and_then(|p| Ok(serde_json::to_string(&p)?))
        }
        Ok(None) => return,
        Err(e) => Err(anyhow::anyhow!("{e:?}")),
    };
    match made {
        Ok(json) => {
            if let Err(e) =
                sqlx::query("UPDATE items SET colors = ? WHERE id = ? AND colors IS NULL")
                    .bind(json)
                    .bind(id)
                    .execute(&state.db)
                    .await
            {
                warn!(item_id = id, error = %e, "cannot save colours");
            }
        }
        Err(e) => warn!(
            item_id = id,
            error = format!("{e:#}"),
            "cannot read poster colours"
        ),
    }
}

/// The ThumbHash of a picture's bytes, as base64url.
fn thumbhash(bytes: &[u8]) -> anyhow::Result<String> {
    // At most 100×100, as the format asks.
    let small = image::load_from_memory(bytes)?
        .thumbnail(100, 100)
        .to_rgba8();
    let hash = thumbhash::rgba_to_thumb_hash(
        small.width() as usize,
        small.height() as usize,
        small.as_raw(),
    );
    Ok(URL_SAFE_NO_PAD.encode(hash))
}

/// Keeps the hash of an item's `kind` picture (`poster` or `backdrop`), made from its `bytes`.
async fn save_hash(state: &AppState, id: i64, kind: &str, bytes: Vec<u8>) {
    let made = tokio::task::spawn_blocking(move || thumbhash(&bytes))
        .await
        .map_err(anyhow::Error::from)
        .and_then(|h| h);
    let saved = match made {
        Ok(hash) => sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET {kind}_hash = ? WHERE id = ?"
        )))
        .bind(hash)
        .bind(id)
        .execute(&state.db)
        .await
        .map(|_| ())
        .map_err(anyhow::Error::from),
        Err(e) => Err(e),
    };
    if let Err(e) = saved {
        warn!(
            item_id = id,
            kind,
            error = format!("{e:#}"),
            "cannot make a picture's hash"
        );
    }
}

/// Hashes made at the same time for pictures being served: a season's frames ask for many.
static HASHES: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

/// Hashes a picture being served (`bytes`) when its item has no hash of it yet: a video's frame,
/// or a picture the library doesn't store. In the background: the picture doesn't wait for it.
pub async fn hash_served(
    state: &AppState,
    id: i64,
    kind: &'static str,
    bytes: &[u8],
) -> sqlx::Result<()> {
    let missing: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {kind}_hash IS NULL FROM items WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    if missing {
        let (state, bytes) = (state.clone(), bytes.to_vec());
        tokio::spawn(async move {
            let _permit = HASHES.acquire().await;
            save_hash(&state, id, kind, bytes).await;
        });
    }
    Ok(())
}
