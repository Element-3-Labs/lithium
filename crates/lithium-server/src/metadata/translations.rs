//! Titles, summaries and taglines in the languages people chose for descriptions
//! (`users.content_language`), from TMDB, into `item_translations`. Reads fall back to the
//! server's language where a row is missing or empty (`api::items`).

use std::collections::HashMap;

use anyhow::Result;
use serde_json::json;
use tracing::{info, warn};

use super::{Agent, BATCH, ProviderSettings, tmdb};

/// A row fetched after the item's last match or refresh is current.
const FRESH: &str =
    "EXISTS (SELECT 1 FROM item_translations t WHERE t.item_id = {i}.id AND t.language = ?1
                     AND t.fetched_at >= coalesce({i}.metadata_updated_at, ''))";

/// (id, library, TMDB id, IMDb id, TheTVDB id).
type ShowRow = (i64, i64, Option<String>, Option<String>, Option<String>);

fn fresh(alias: &str) -> String {
    FRESH.replace("{i}", alias)
}

impl Agent {
    /// Fetches what's missing or stale for each language in use, until done or other work waits.
    pub(super) async fn translations_pass(&self, settings: &ProviderSettings) -> Result<()> {
        let Some(key) = settings.tmdb_key.as_deref() else {
            return Ok(());
        };
        let languages: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT content_language FROM users WHERE coalesce(content_language, '') NOT IN ('', ?)",
        )
        .bind(&settings.language)
        .fetch_all(&self.db)
        .await?;
        let mut done = 0usize;
        for language in &languages {
            match self.translate(key, language).await {
                Ok(n) => done += n,
                // Left stale: the next run asks again.
                Err(e) => warn!(
                    language,
                    error = format!("{e:#}"),
                    "fetching translations failed"
                ),
            }
            if self.others_waiting() {
                break;
            }
        }
        if done > 0 {
            info!(titles = done, "translations updated");
        }
        Ok(())
    }

    async fn translate(&self, key: &str, language: &str) -> Result<usize> {
        let mut done = 0;
        // Cursors by id: a row that stays stale (clock skew) can't loop.
        let mut after = 0i64;
        loop {
            if self.others_waiting() {
                return Ok(done);
            }
            let movies: Vec<(i64, i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT i.id, i.library_id, coalesce(json_extract(i.external_ids, '$.tmdb'), i.provider_id) FROM items i
                 WHERE i.kind = 'movie' AND i.metadata_status = 'matched' AND i.id > ?2 AND NOT {}
                 ORDER BY i.id LIMIT ?3",
                fresh("i")
            )))
            .bind(language)
            .bind(after)
            .bind(BATCH)
            .fetch_all(&self.db)
            .await?;
            let Some(last) = movies.last() else { break };
            after = last.0;
            for (id, library_id, tmdb_id) in movies {
                let text = tmdb::text(&self.http, key, language, "movie", &tmdb_id).await?;
                self.store_translations(language, &[(id, text.unwrap_or_default())])
                    .await?;
                self.events
                    .publish("metadata.updated", json!({ "library_id": library_id }));
                done += 1;
            }
        }
        let mut after = 0i64;
        loop {
            if self.others_waiting() {
                return Ok(done);
            }
            let shows: Vec<ShowRow> =
                sqlx::query_as(sqlx::AssertSqlSafe(format!(
                    "SELECT s.id, s.library_id, json_extract(s.external_ids, '$.tmdb'),
                            json_extract(s.external_ids, '$.imdb'), json_extract(s.external_ids, '$.thetvdb')
                     FROM items s
                     WHERE s.kind = 'show' AND s.metadata_status = 'matched' AND s.id > ?2
                       AND (NOT {} OR EXISTS (SELECT 1 FROM items d LEFT JOIN items p ON p.id = d.parent_id
                                              WHERE (d.parent_id = s.id OR p.parent_id = s.id) AND NOT {}))
                     ORDER BY s.id LIMIT ?3",
                    fresh("s"),
                    fresh("d")
                )))
                .bind(language)
                .bind(after)
                .bind(BATCH)
                .fetch_all(&self.db)
                .await?;
            let Some(last) = shows.last() else { break };
            after = last.0;
            for (id, library_id, tmdb_id, imdb, tvdb) in shows {
                let texts = self
                    .show_texts(key, language, id, tmdb_id, imdb, tvdb)
                    .await?;
                self.store_translations(language, &texts).await?;
                self.events
                    .publish("metadata.updated", json!({ "library_id": library_id }));
                done += 1;
            }
        }
        Ok(done)
    }

    /// The show's, its seasons' and its episodes' texts (empty for those TMDB doesn't have).
    async fn show_texts(
        &self,
        key: &str,
        language: &str,
        show: i64,
        tmdb_id: Option<String>,
        imdb: Option<String>,
        tvdb: Option<String>,
    ) -> Result<Vec<(i64, tmdb::Text)>> {
        // (id, season number, episode number): a season has no episode number.
        let members: Vec<(i64, Option<i64>, Option<i64>)> = sqlx::query_as(
            "SELECT d.id,
                    CASE d.kind WHEN 'season' THEN d.index_number ELSE p.index_number END,
                    CASE d.kind WHEN 'episode' THEN d.index_number END
             FROM items d LEFT JOIN items p ON p.id = d.parent_id
             WHERE (d.parent_id = ?1 AND d.kind = 'season') OR (p.parent_id = ?1 AND d.kind = 'episode')",
        )
        .bind(show)
        .fetch_all(&self.db)
        .await?;
        let mut tmdb_id = tmdb_id;
        for (source, id) in [("imdb_id", imdb), ("tvdb_id", tvdb)] {
            if let (None, Some(id)) = (&tmdb_id, id) {
                tmdb_id = tmdb::find_show(&self.http, key, source, &id).await?;
            }
        }
        let mut show_text = tmdb::Text::default();
        let mut seasons = HashMap::new();
        if let Some(tmdb_id) = tmdb_id {
            show_text = tmdb::text(&self.http, key, language, "tv", &tmdb_id)
                .await?
                .unwrap_or_default();
            let mut numbers: Vec<i64> = members.iter().filter_map(|m| m.1).collect();
            numbers.sort_unstable();
            numbers.dedup();
            for number in numbers {
                if let Some((text, episodes)) =
                    tmdb::season_text(&self.http, key, language, &tmdb_id, number).await?
                {
                    seasons.insert(
                        number,
                        (text, episodes.into_iter().collect::<HashMap<_, _>>()),
                    );
                }
            }
        }
        let mut texts = vec![(show, show_text)];
        for (id, season, episode) in members {
            let text = season
                .and_then(|n| seasons.get_mut(&n))
                .and_then(|(text, episodes)| match episode {
                    None => Some(std::mem::take(text)),
                    Some(e) => episodes.remove(&e),
                });
            texts.push((id, text.unwrap_or_default()));
        }
        Ok(texts)
    }

    async fn store_translations(&self, language: &str, texts: &[(i64, tmdb::Text)]) -> Result<()> {
        let mut tx = crate::db::begin_write(&self.db).await?;
        for (id, text) in texts {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO item_translations (item_id, language, title, overview, tagline, fetched_at)
                 VALUES (?, ?, ?, ?, ?, {NOW})
                 ON CONFLICT (item_id, language) DO UPDATE SET title = excluded.title,
                   overview = excluded.overview, tagline = excluded.tagline, fetched_at = excluded.fetched_at",
                NOW = crate::auth::NOW
            )))
            .bind(id)
            .bind(language)
            .bind(&text.title)
            .bind(&text.overview)
            .bind(&text.tagline)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }
}
