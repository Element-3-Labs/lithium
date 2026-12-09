//! What Jellyfin and Navidrome imports write, once: a person's favorites, ratings, plays and
//! playlists. Written straight to the tables (not through the playback or playlist handlers), so
//! nothing imported is sent on to Last.fm or ListenBrainz.

use std::collections::HashSet;

use anyhow::{Result, anyhow};

use super::SyncResult;
use super::matching::{Track, Tracks};
use crate::AppState;
use crate::api::playlists;

/// One import run of a connection.
pub struct Import<'a> {
    state: &'a AppState,
    connection: i64,
    tracks: Tracks,
    /// Labels of the tracks not found, each counted once.
    missing: HashSet<String>,
    pub result: SyncResult,
}

impl<'a> Import<'a> {
    pub async fn new(state: &'a AppState, connection: i64) -> Result<Self> {
        Ok(Self {
            state,
            connection,
            tracks: Tracks::load(&state.db).await?,
            missing: HashSet::new(),
            result: SyncResult::default(),
        })
    }

    /// The Lithium track, or none (listed as unmatched).
    pub fn track(&mut self, track: &Track) -> Option<i64> {
        let found = self.tracks.find(track);
        if found.is_none() {
            let label = match track.artists.first() {
                Some(artist) => format!("{artist} · {}", track.title),
                None => track.title.to_owned(),
            };
            if self.missing.insert(label.clone()) {
                self.result.unmatched(label);
            }
        }
        found
    }

    async fn marked(&self, key: &str) -> Result<bool> {
        Ok(sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM app_sync_marks WHERE connection_id = ? AND key = ?",
        )
        .bind(self.connection)
        .bind(key)
        .fetch_one(&self.state.db)
        .await?
            > 0)
    }

    async fn mark(&self, key: &str, value: &str) -> Result<()> {
        sqlx::query("INSERT INTO app_sync_marks (connection_id, key, value) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value")
            .bind(self.connection)
            .bind(key)
            .bind(value)
            .execute(&self.state.db)
            .await?;
        Ok(())
    }

    /// Adds the person's favorites not imported before to their Favorites (one removed in
    /// Lithium since stays removed).
    pub async fn favorites(&mut self, user: i64, items: &[i64]) -> Result<()> {
        let mut new = Vec::new();
        for item in items {
            let key = format!("favorite {user} {item}");
            if !self.marked(&key).await? {
                new.push((*item, key));
            }
        }
        if new.is_empty() {
            return Ok(());
        }
        let state = self.state;
        let favorites = playlists::builtin_id(state, user, "favorites")
            .await
            .map_err(|e| anyhow!("{e}"))?;
        let added = playlists::append(state, favorites, user, new.iter().map(|(item, _)| *item))
            .await
            .map_err(|e| anyhow!("{e}"))?;
        playlists::touch(state, favorites)
            .await
            .map_err(|e| anyhow!("{e}"))?;
        for (_, key) in &new {
            self.mark(key, "1").await?;
        }
        add(&mut self.result, "favorites", added);
        Ok(())
    }

    /// The person's rating (0–10), unless they already rated it in Lithium.
    pub async fn rating(&mut self, user: i64, item: i64, rating: f64) -> Result<()> {
        let added = sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (?, ?, ?, {})
             ON CONFLICT (user_id, item_id) DO NOTHING",
            crate::auth::NOW
        )))
        .bind(user)
        .bind(item)
        .bind(rating.clamp(0.0, 10.0))
        .execute(&self.state.db)
        .await?
        .rows_affected();
        add(&mut self.result, "ratings", added as i64);
        Ok(())
    }

    /// The person's play count and last play (RFC 3339), where they're more or newer than Lithium's.
    pub async fn plays(
        &mut self,
        user: i64,
        item: i64,
        count: i64,
        last: Option<&str>,
    ) -> Result<()> {
        let last = last
            .and_then(|at| chrono::DateTime::parse_from_rfc3339(at).ok())
            .map(|at| {
                at.with_timezone(&chrono::Utc)
                    .format("%Y-%m-%dT%H:%M:%SZ")
                    .to_string()
            });
        if count <= 0 && last.is_none() {
            return Ok(());
        }
        let changed = sqlx::query(
            "INSERT INTO user_item_state (user_id, item_id, watched, play_count, last_played_at) VALUES (?1, ?2, 1, ?3, ?4)
             ON CONFLICT (user_id, item_id) DO UPDATE SET watched = 1, play_count = max(play_count, ?3),
                 last_played_at = CASE WHEN last_played_at IS NULL OR last_played_at < ?4 THEN ?4 ELSE last_played_at END
             WHERE user_item_state.play_count < ?3 OR (?4 IS NOT NULL AND (user_item_state.last_played_at IS NULL OR user_item_state.last_played_at < ?4))",
        )
        .bind(user)
        .bind(item)
        .bind(count.max(1))
        .bind(&last)
        .execute(&self.state.db)
        .await?
        .rows_affected();
        if changed > 0 {
            crate::sync::stamp_state(self.state, user, item)
                .await
                .map_err(|e| anyhow!("{e}"))?;
            self.result.count("played");
        }
        Ok(())
    }

    /// Copies the person's playlist `key` once, as `name` with what Lithium has of it.
    pub async fn playlist(
        &mut self,
        user: i64,
        key: &str,
        name: &str,
        from: &str,
        items: Vec<i64>,
    ) -> Result<()> {
        let mark = format!("playlist {user} {key}");
        if items.is_empty() || self.marked(&mark).await? {
            return Ok(());
        }
        let state = self.state;
        let name: String = name.trim().chars().take(playlists::MAX_NAME).collect();
        let name = if name.is_empty() { "Playlist" } else { &name };
        let id = playlists::insert(state, user, name, Some(from), None, "manual", None)
            .await
            .map_err(|e| anyhow!("{e}"))?;
        let added = playlists::append(state, id, user, items.into_iter())
            .await
            .map_err(|e| anyhow!("{e}"))?;
        crate::sync::stamp_playlist(state, id)
            .await
            .map_err(|e| anyhow!("{e}"))?;
        self.mark(&mark, &id.to_string()).await?;
        self.result.count("playlists");
        add(&mut self.result, "playlist items", added);
        Ok(())
    }
}

fn add(result: &mut SyncResult, what: &str, n: i64) {
    if n > 0 {
        *result.counts.entry(what.to_owned()).or_default() += n;
    }
}
