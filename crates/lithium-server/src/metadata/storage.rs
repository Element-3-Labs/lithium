//! Storing artwork per the library's settings: in the server cache, next to the media (as files
//! Lithium owns, recorded in the ledger), or not at all (fetched when shown).

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::Result;

use super::{Agent, images};
use crate::library::ItemKind;
use crate::library::artwork::{self, ArtworkStorage};

/// Where the bytes to store come from.
pub enum Source<'a> {
    /// The provider's image (`None`: the provider has none).
    Download(Option<&'a str>),
    /// The copy already stored (server cache, or a file Lithium wrote next to the media).
    Existing,
    /// Bytes fetched already (a linked server's image).
    Bytes(Vec<u8>),
}

/// Remote images for libraries that don't store artwork, kept in memory up to a byte budget.
pub struct RemoteCache {
    entries: HashMap<String, Arc<Vec<u8>>>,
    order: VecDeque<String>,
    size: usize,
    budget: usize,
}

impl RemoteCache {
    pub fn new(budget: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            size: 0,
            budget,
        }
    }

    pub fn get(&self, key: &str) -> Option<Arc<Vec<u8>>> {
        self.entries.get(key).cloned()
    }

    /// Adds an entry, dropping the oldest ones beyond the budget.
    pub fn put(&mut self, key: String, bytes: Arc<Vec<u8>>) {
        if bytes.len() > self.budget || self.entries.contains_key(&key) {
            return;
        }
        self.size += bytes.len();
        self.order.push_back(key.clone());
        self.entries.insert(key, bytes);
        while self.size > self.budget
            && let Some(old) = self.order.pop_front()
        {
            if let Some(removed) = self.entries.remove(&old) {
                self.size -= removed.len();
            }
        }
    }
}

impl Agent {
    async fn fetch(&self, url: &str) -> Result<Option<Vec<u8>>> {
        let response = self.http.client.get(url).send().await?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        Ok(Some(response.error_for_status()?.bytes().await?.to_vec()))
    }

    /// Stores (or drops) an item's `kind` image per its library's settings. The owner's own
    /// artwork always wins and is never touched. Returns the stored file, for the palette.
    pub async fn store_artwork(
        &self,
        item_id: i64,
        kind: &str,
        source: Source<'_>,
    ) -> Result<Option<PathBuf>> {
        let settings = artwork::settings_of_item(&self.db, item_id).await?;
        let (item_kind, stored, local, stored_quality): (
            ItemKind,
            Option<String>,
            Option<String>,
            Option<i64>,
        ) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT kind, {kind}, local_{kind}, artwork_quality FROM items WHERE id = ?"
        )))
        .bind(item_id)
        .fetch_one(&self.db)
        .await?;
        let local_path = local
            .as_deref()
            .filter(|p| !p.starts_with("embedded:"))
            .map(PathBuf::from);
        let ours = match &local_path {
            Some(path) => artwork::is_ours_unchanged(&self.db, &self.shares, path).await?,
            None => false,
        };
        if local.is_some() && !ours {
            images::clear(&self.images_dir, item_id, kind).await?;
            self.set_stored(item_id, kind, None, local.as_deref())
                .await?;
            return Ok(None);
        }

        // Episodes never keep provider artwork: their picture is a frame of their video.
        let source = match (item_kind, source) {
            (ItemKind::Episode, Source::Download(_)) => Source::Download(None),
            (_, source) => source,
        };
        let cache_file = stored.map(|f| images::item_dir(&self.images_dir, item_id).join(f));
        let existing = matches!(source, Source::Existing);
        let bytes = match source {
            Source::Bytes(bytes) => Some(bytes),
            Source::Download(Some(url)) => self.fetch(url).await?,
            Source::Download(None) => None,
            Source::Existing => {
                let existing = cache_file.clone().or(local_path.clone().filter(|_| ours));
                match existing {
                    Some(path) => self
                        .shares
                        .read(&path.to_string_lossy(), 64 << 20)
                        .await
                        .ok(),
                    None => None,
                }
            }
        };
        let reuse_as_is = existing && stored_quality == settings.quality;
        let bytes = match (bytes, settings.quality) {
            (Some(bytes), Some(quality))
                if !reuse_as_is && settings.storage != ArtworkStorage::None =>
            {
                let width = artwork::max_width(item_kind, kind);
                Some(
                    tokio::task::spawn_blocking(move || {
                        artwork::compress(&bytes, width, quality as u8)
                    })
                    .await??,
                )
            }
            (bytes, _) => bytes,
        };

        // Drop whatever no longer matches the mode, then store.
        let target = match settings.storage {
            ArtworkStorage::Media => {
                let targets = artwork::targets(&self.db, item_id).await?;
                if kind == "poster" {
                    targets.poster
                } else {
                    targets.backdrop
                }
            }
            _ => None,
        };
        if ours
            && let Some(path) = &local_path
            && target.as_deref() != Some(path.as_path())
        {
            artwork::remove_ours(&self.db, &self.shares, path).await?;
        }
        images::clear(&self.images_dir, item_id, kind).await?;
        let Some(bytes) = bytes else {
            self.set_stored(item_id, kind, None, None).await?;
            return Ok(None);
        };
        let stored = match (settings.storage, target) {
            (ArtworkStorage::None, _) => {
                self.set_stored(item_id, kind, None, None).await?;
                None
            }
            (ArtworkStorage::Media, Some(target)) => {
                // `false`: the owner has a file there, which then counts as theirs.
                artwork::write_ours(
                    &self.db,
                    &self.shares,
                    &target,
                    settings.library_id,
                    item_id,
                    kind,
                    &bytes,
                )
                .await?;
                self.set_stored(item_id, kind, None, Some(&target.to_string_lossy()))
                    .await?;
                Some(target)
            }
            // Cache, or media without a place for this image (e.g. an artist at a library root).
            _ => {
                let extension = match image::guess_format(&bytes) {
                    Ok(image::ImageFormat::Png) => "png",
                    Ok(image::ImageFormat::WebP) => "webp",
                    _ => "jpg",
                };
                let file = format!("{kind}.{extension}");
                let dir = images::item_dir(&self.images_dir, item_id);
                tokio::fs::create_dir_all(&dir).await?;
                tokio::fs::write(dir.join(&file), &bytes).await?;
                self.set_stored(item_id, kind, Some(&file), None).await?;
                Some(dir.join(file))
            }
        };
        sqlx::query("UPDATE items SET artwork_quality = ? WHERE id = ?")
            .bind(settings.quality)
            .bind(item_id)
            .execute(&self.db)
            .await?;
        Ok(stored)
    }

    /// Sets an item's colours from its stored poster at `path` (left as they are when unreadable).
    pub async fn set_palette(&self, item_id: i64, path: PathBuf) {
        let colors =
            match tokio::task::spawn_blocking(move || super::palette::from_file(&path)).await {
                Ok(Ok(palette)) => serde_json::to_string(&palette).ok(),
                Ok(Err(e)) => {
                    tracing::warn!(
                        item_id,
                        error = format!("{e:#}"),
                        "cannot read artwork palette"
                    );
                    None
                }
                Err(_) => None,
            };
        if let Some(colors) = colors
            && let Err(e) = sqlx::query("UPDATE items SET colors = ? WHERE id = ?")
                .bind(colors)
                .bind(item_id)
                .execute(&self.db)
                .await
        {
            tracing::warn!(item_id, error = %e, "cannot store artwork palette");
        }
    }

    /// Records the cache file and the local file (owner's or ours) of an item's image.
    async fn set_stored(
        &self,
        item_id: i64,
        kind: &str,
        file: Option<&str>,
        local: Option<&str>,
    ) -> Result<()> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() as i64);
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET {kind} = ?1, local_mtime = CASE WHEN ?2 IS NOT local_{kind} THEN ?3 ELSE local_mtime END,
                local_{kind} = ?2, images_pending = 1
             WHERE id = ?4"
        )))
        .bind(file)
        .bind(local)
        .bind(now)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    /// A provider image for a library that doesn't store artwork, resized to `width`'s bucket
    /// (as WebP when `webp`, FFmpeg's path, is given and works), from memory when it was fetched
    /// recently. The flag says whether it's WebP.
    pub async fn remote_image(
        &self,
        url: &str,
        width: Option<u32>,
        webp: Option<&Path>,
    ) -> Result<Option<(Arc<Vec<u8>>, bool)>> {
        let webp = webp.filter(|_| width.is_some());
        let key = format!(
            "{url}#{}{}",
            width.map_or(0, images::bucket),
            if webp.is_some() { "w" } else { "" }
        );
        if let Some(hit) = self
            .remote_images
            .lock()
            .expect("remote cache lock")
            .get(&key)
        {
            let webp = images::is_webp(&hit);
            return Ok(Some((hit, webp)));
        }
        let Some(bytes) = self.fetch(url).await? else {
            return Ok(None);
        };
        let bytes = match width {
            Some(width) => {
                let width = images::bucket(width);
                tokio::task::spawn_blocking(move || artwork::compress(&bytes, width, 85)).await??
            }
            None => bytes,
        };
        let made = match webp {
            Some(ffmpeg) => images::webp_bytes(ffmpeg, &bytes).await,
            None => None,
        };
        let hit = match made {
            Some(webp) => (Arc::new(webp), true),
            None => (Arc::new(bytes), false),
        };
        self.remote_images
            .lock()
            .expect("remote cache lock")
            .put(key, Arc::clone(&hit.0));
        Ok(Some(hit))
    }
}

/// Whether a path is an NFO or image Lithium wrote and nobody changed (then it isn't the
/// owner's information, and is not read as such).
pub async fn is_ours(db: &sqlx::SqlitePool, files: &crate::share::Shares, path: &str) -> bool {
    artwork::is_ours_unchanged(db, files, Path::new(path))
        .await
        .unwrap_or(false)
}

/// Heads the NFOs Lithium keeps up to date from the providers.
const WRITTEN: &str = "<!-- written by Lithium -->";

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

impl Agent {
    /// Brings items whose library settings changed in line: artwork (`artwork_pending` 1) and
    /// written NFO files (1 or 2). Resumable: progress is kept on each item.
    pub(super) async fn artwork_pass(&self) -> Result<()> {
        loop {
            if self.others_waiting() {
                return Ok(());
            }
            let settings = super::provider_settings(&self.db).await?;
            self.report(Some(super::Phase::Artwork), &settings, &self.scanning_now())
                .await?;
            self.jobs.hold(super::JOB_ARTWORK).await;
            let batch: Vec<(i64, i64, i64)> = sqlx::query_as(
                "SELECT id, library_id, artwork_pending FROM items WHERE artwork_pending != 0 ORDER BY id LIMIT 50",
            )
            .fetch_all(&self.db)
            .await?;
            if batch.is_empty() {
                return Ok(());
            }
            let mut libraries = Vec::new();
            for (id, library_id, pending) in batch {
                if pending == 1
                    && let Err(e) = self.restore_artwork(id).await
                {
                    tracing::warn!(
                        item_id = id,
                        error = format!("{e:#}"),
                        "cannot move artwork"
                    );
                }
                if let Err(e) = self.sync_nfo(id).await {
                    tracing::warn!(item_id = id, error = format!("{e:#}"), "cannot write NFO");
                }
                sqlx::query("UPDATE items SET artwork_pending = 0 WHERE id = ?")
                    .bind(id)
                    .execute(&self.db)
                    .await?;
                if !libraries.contains(&library_id) {
                    libraries.push(library_id);
                }
            }
            for library_id in libraries {
                let (remaining,): (i64,) = sqlx::query_as(
                    "SELECT count(*) FROM items WHERE library_id = ? AND artwork_pending != 0",
                )
                .bind(library_id)
                .fetch_one(&self.db)
                .await?;
                self.events.publish(
                    "artwork.progress",
                    serde_json::json!({ "library_id": library_id, "remaining": remaining }),
                );
            }
        }
    }

    /// Re-stores an item's artwork for its library's current mode and quality, reusing the copy
    /// it has when that is good enough, else downloading the provider's original again.
    async fn restore_artwork(&self, item_id: i64) -> Result<()> {
        let settings = artwork::settings_of_item(&self.db, item_id).await?;
        let row: (Option<i64>, String) =
            sqlx::query_as("SELECT artwork_quality, metadata_status FROM items WHERE id = ?")
                .bind(item_id)
                .fetch_one(&self.db)
                .await?;
        let (stored_quality, status) = row;
        let mut missing_remote = false;
        for kind in ["poster", "backdrop"] {
            let (stored, local, remote): (Option<String>, Option<String>, Option<String>) =
                sqlx::query_as(sqlx::AssertSqlSafe(format!(
                    "SELECT {kind}, local_{kind}, {kind}_remote FROM items WHERE id = ?"
                )))
                .bind(item_id)
                .fetch_one(&self.db)
                .await?;
            let ours = match &local {
                Some(path) => is_ours(&self.db, &self.shares, path).await,
                None => false,
            };
            if local.is_some() && !ours {
                continue; // the owner's artwork: nothing to move
            }
            let has_copy = stored.is_some() || ours;
            let good_enough = stored_quality.is_none() || stored_quality == settings.quality;
            let source = if settings.storage == ArtworkStorage::None || (has_copy && good_enough) {
                Source::Existing
            } else if let Some(url) = remote.as_deref() {
                Source::Download(Some(url))
            } else if has_copy {
                Source::Existing
            } else {
                continue;
            };
            missing_remote |= has_copy && remote.is_none();
            self.store_artwork(item_id, kind, source).await?;
        }
        // Matched before provider URLs were kept: fetch by id once to learn them.
        if missing_remote && settings.storage == ArtworkStorage::None && status == "matched" {
            sqlx::query("UPDATE items SET metadata_status = 'pending' WHERE id = ?")
                .bind(item_id)
                .execute(&self.db)
                .await?;
        }
        Ok(())
    }

    /// Writes (or removes) the NFO Lithium keeps for an item, per its library's setting. An NFO
    /// the owner has is never touched.
    async fn sync_nfo(&self, item_id: i64) -> Result<()> {
        let settings = artwork::settings_of_item(&self.db, item_id).await?;
        let (kind, local, saved_fix): (ItemKind, Option<String>, Option<String>) =
            sqlx::query_as("SELECT kind, local_nfo, match_saved_to FROM items WHERE id = ?")
                .bind(item_id)
                .fetch_one(&self.db)
                .await?;
        if !matches!(
            kind,
            ItemKind::Movie | ItemKind::Show | ItemKind::Episode | ItemKind::Video
        ) {
            return Ok(());
        }
        let ours = match &local {
            Some(path) => is_ours(&self.db, &self.shares, path).await,
            None => false,
        };
        if local.is_some() && !ours {
            return Ok(());
        }
        if !settings.write_nfo {
            if let Some(path) = local.filter(|_| ours) {
                artwork::remove_ours(&self.db, &self.shares, Path::new(&path)).await?;
                self.set_local_nfo(item_id, None).await?;
                // A match an admin fixed stays saved: the full NFO gives way to the small one.
                if saved_fix.as_deref() == Some(path.as_str()) {
                    self.save_fix(item_id).await?;
                }
            }
            return Ok(());
        }
        let Some(target) = artwork::targets(&self.db, item_id).await?.nfo else {
            return Ok(());
        };
        let xml = self.kodi_nfo(item_id, kind).await?;
        if artwork::write_ours(
            &self.db,
            &self.shares,
            &target,
            settings.library_id,
            item_id,
            "nfo",
            xml.as_bytes(),
        )
        .await?
        {
            self.set_local_nfo(item_id, Some(&target.to_string_lossy()))
                .await?;
        }
        Ok(())
    }

    /// Rewrites the NFO of a title described by hand when it was imported ([`super::nfo::ADDED`])
    /// from what Lithium knows now, so the disk follows an edit made in the app. Any other NFO is
    /// left alone.
    pub async fn sync_added_nfo(&self, item_id: i64) -> Result<()> {
        let (kind, path): (ItemKind, Option<String>) =
            sqlx::query_as("SELECT kind, local_nfo FROM items WHERE id = ?")
                .bind(item_id)
                .fetch_one(&self.db)
                .await?;
        let Some(path) = path else { return Ok(()) };
        let now = self.shares.read(&path, super::nfo::MAX_SIZE).await?;
        if !String::from_utf8_lossy(&now).contains(super::nfo::ADDED) {
            return Ok(());
        }
        let xml = self.kodi_nfo(item_id, kind).await?;
        let xml = xml.replacen(WRITTEN, super::nfo::ADDED, 1);
        let end = xml.rfind("</").unwrap_or(xml.len());
        let xml = format!(
            "{}  <lockdata>true</lockdata>\n{}",
            &xml[..end],
            &xml[end..]
        );
        self.shares.write(&path, xml.as_bytes()).await?;
        Ok(())
    }

    async fn set_local_nfo(&self, item_id: i64, path: Option<&str>) -> Result<()> {
        sqlx::query("UPDATE items SET local_nfo = ? WHERE id = ?")
            .bind(path)
            .bind(item_id)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    /// A Kodi-format NFO from what Lithium knows about the item.
    async fn kodi_nfo(&self, item_id: i64, kind: ItemKind) -> Result<String> {
        #[derive(sqlx::FromRow)]
        struct Row {
            title: String,
            year: Option<i64>,
            overview: Option<String>,
            tagline: Option<String>,
            runtime: Option<i64>,
            content_rating: Option<String>,
            air_date: Option<String>,
            genres: String,
            studios: String,
            scores: String,
            external_ids: String,
            index_number: Option<i64>,
            season: Option<i64>,
            parent: Option<String>,
        }
        let row: Row = sqlx::query_as(
            "SELECT i.title, i.year, i.overview, i.tagline, i.runtime, i.content_rating, i.air_date,
                    i.genres, i.studios, i.scores, i.external_ids, i.index_number, p.index_number AS season, p.title AS parent
             FROM items i LEFT JOIN items p ON p.id = i.parent_id WHERE i.id = ?",
        )
        .bind(item_id)
        .fetch_one(&self.db)
        .await?;
        let credits: Vec<(String, String, String, Option<String>)> = sqlx::query_as(
            "SELECT p.name, c.role, c.character, p.photo_source FROM item_credits c JOIN people p ON p.id = c.person_id
             WHERE c.item_id = ? ORDER BY c.position",
        )
        .bind(item_id)
        .fetch_all(&self.db)
        .await?;
        let root = match kind {
            ItemKind::Show => "tvshow",
            ItemKind::Episode => "episodedetails",
            ItemKind::Video => "musicvideo",
            ItemKind::Album => "album",
            _ => "movie",
        };
        let mut xml = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n{WRITTEN}\n<{root}>\n"
        );
        let mut tag = |name: &str, value: Option<String>| {
            if let Some(value) = value.filter(|v| !v.is_empty()) {
                xml.push_str(&format!("  <{name}>{}</{name}>\n", escape(&value)));
            }
        };
        tag("title", Some(row.title));
        tag("year", row.year.map(|y| y.to_string()));
        tag("plot", row.overview);
        tag("tagline", row.tagline);
        tag("runtime", row.runtime.map(|r| r.to_string()));
        tag("mpaa", row.content_rating);
        tag(
            if kind == ItemKind::Episode {
                "aired"
            } else {
                "premiered"
            },
            row.air_date,
        );
        if kind == ItemKind::Episode {
            tag("season", row.season.map(|s| s.to_string()));
            tag("episode", row.index_number.map(|e| e.to_string()));
        }
        if kind == ItemKind::Album {
            tag("artist", row.parent);
        }
        for genre in serde_json::from_str::<Vec<String>>(&row.genres).unwrap_or_default() {
            tag("genre", Some(genre));
        }
        for studio in serde_json::from_str::<Vec<String>>(&row.studios).unwrap_or_default() {
            tag("studio", Some(studio));
        }
        let ids: std::collections::BTreeMap<String, String> =
            serde_json::from_str(&row.external_ids).unwrap_or_default();
        for (key, kodi) in [
            ("tmdb", "tmdb"),
            ("imdb", "imdb"),
            ("thetvdb", "tvdb"),
            ("tvmaze", "tvmaze"),
        ] {
            if let Some(id) = ids.get(key) {
                xml.push_str(&format!(
                    "  <uniqueid type=\"{kodi}\">{}</uniqueid>\n",
                    escape(id)
                ));
            }
        }
        if let Some(id) = ids.get("musicbrainz").filter(|_| kind == ItemKind::Album) {
            xml.push_str(&format!(
                "  <musicbrainzreleasegroupid>{}</musicbrainzreleasegroupid>\n",
                escape(id)
            ));
        }
        let scores: Vec<super::details::Score> =
            serde_json::from_str(&row.scores).unwrap_or_default();
        let named: Vec<_> = scores
            .iter()
            .filter_map(|s| match s.source.as_str() {
                "tmdb" => Some(("themoviedb", s)),
                "imdb" => Some(("imdb", s)),
                _ => None,
            })
            .collect();
        if !named.is_empty() {
            xml.push_str("  <ratings>\n");
            for (name, score) in named {
                xml.push_str(&format!(
                    "    <rating name=\"{name}\" max=\"{}\"><value>{}</value>",
                    score.max, score.value
                ));
                if let Some(votes) = score.votes {
                    xml.push_str(&format!("<votes>{votes}</votes>"));
                }
                xml.push_str("</rating>\n");
            }
            xml.push_str("  </ratings>\n");
        }
        for (name, role, character, photo) in credits {
            match role.as_str() {
                "actor" => {
                    xml.push_str(&format!("  <actor>\n    <name>{}</name>\n", escape(&name)));
                    if !character.is_empty() {
                        xml.push_str(&format!("    <role>{}</role>\n", escape(&character)));
                    }
                    if let Some(photo) = photo {
                        xml.push_str(&format!("    <thumb>{}</thumb>\n", escape(&photo)));
                    }
                    xml.push_str("  </actor>\n");
                }
                "director" => xml.push_str(&format!("  <director>{}</director>\n", escape(&name))),
                "writer" | "creator" => {
                    xml.push_str(&format!("  <credits>{}</credits>\n", escape(&name)))
                }
                _ => {}
            }
        }
        xml.push_str(&format!("</{root}>\n"));
        Ok(xml)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_cache_keeps_to_its_budget() {
        let mut cache = RemoteCache::new(10);
        cache.put("a".into(), Arc::new(vec![0; 4]));
        cache.put("b".into(), Arc::new(vec![0; 4]));
        cache.put("c".into(), Arc::new(vec![0; 4]));
        assert!(cache.get("a").is_none(), "oldest dropped");
        assert!(cache.get("b").is_some() && cache.get("c").is_some());
        cache.put("huge".into(), Arc::new(vec![0; 11]));
        assert!(cache.get("huge").is_none());
    }
}
