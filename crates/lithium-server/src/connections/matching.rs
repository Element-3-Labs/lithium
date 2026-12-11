//! Finding another app's tracks in Lithium: by MusicBrainz id, then by file, then by artist, album
//! and title.

use std::collections::HashMap;

use anyhow::Result;
use sqlx::SqlitePool;

/// Lowercase letters and digits only: "The Matrix: Reloaded" → "thematrixreloaded".
pub fn normal(title: &str) -> String {
    title
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// A track as another app names it.
#[derive(Debug, Default)]
pub struct Track<'a> {
    /// Its MusicBrainz ids (recording or track), any of which may be Lithium's.
    pub mbids: Vec<&'a str>,
    /// Album artist first, then the track's own artists.
    pub artists: Vec<&'a str>,
    pub album: &'a str,
    pub title: &'a str,
    /// Its file's path as the other app sees it (its root may differ from Lithium's).
    pub file: Option<&'a str>,
}

/// A file's album folder and name, the part of its path two apps reading the same disk share:
/// `/data/Daft Punk/Discovery/01.flac` → `Discovery/01.flac`.
fn file_key(path: &str) -> Option<String> {
    let mut parts = path.rsplit(['/', '\\']).filter(|p| !p.is_empty());
    let (name, folder) = (parts.next()?, parts.next()?);
    Some(format!("{folder}/{name}"))
}

/// Lithium's tracks, ready to match another app's.
#[derive(Default)]
pub struct Tracks {
    by_mbid: HashMap<String, i64>,
    by_name: HashMap<(String, String, String), i64>,
    /// `None`: several of Lithium's tracks share the key, so it names none.
    by_file: HashMap<String, Option<i64>>,
}

impl Tracks {
    pub async fn load(db: &SqlitePool) -> Result<Self> {
        let mut tracks = Self::default();
        let rows: Vec<(i64, String, String, String, Option<String>)> = sqlx::query_as(
            "SELECT t.id, ar.title, al.title, t.title, json_extract(t.external_ids, '$.musicbrainz')
             FROM items t JOIN items al ON al.id = t.parent_id JOIN items ar ON ar.id = al.parent_id
             WHERE t.kind = 'track'",
        )
        .fetch_all(db)
        .await?;
        for (id, artist, album, title, mbid) in rows {
            if let Some(mbid) = mbid.filter(|m| !m.is_empty()) {
                tracks.by_mbid.entry(mbid).or_insert(id);
            }
            tracks.insert(&artist, &album, &title, id);
        }
        let files: Vec<(i64, String)> = sqlx::query_as(
            "SELECT f.item_id, f.path FROM media_files f JOIN items t ON t.id = f.item_id WHERE t.kind = 'track'",
        )
        .fetch_all(db)
        .await?;
        for (id, path) in files {
            tracks.insert_file(&path, id);
        }
        Ok(tracks)
    }

    pub fn insert(&mut self, artist: &str, album: &str, title: &str, id: i64) {
        self.by_name
            .insert((normal(artist), normal(album), normal(title)), id);
    }

    fn insert_file(&mut self, path: &str, id: i64) {
        if let Some(key) = file_key(path) {
            self.by_file
                .entry(key)
                .and_modify(|found| *found = found.filter(|f| *f == id))
                .or_insert(Some(id));
        }
    }

    pub fn find(&self, track: &Track) -> Option<i64> {
        let by_id = track
            .mbids
            .iter()
            .find_map(|m| self.by_mbid.get(*m).copied());
        let by_file = || {
            let key = file_key(track.file?)?;
            self.by_file.get(&key).copied().flatten()
        };
        by_id.or_else(by_file).or_else(|| {
            let (album, title) = (normal(track.album), normal(track.title));
            track.artists.iter().find_map(|artist| {
                self.by_name
                    .get(&(normal(artist), album.clone(), title.clone()))
                    .copied()
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_compare_without_case_or_punctuation() {
        assert_eq!(
            normal("The Matrix: Reloaded!"),
            normal("the matrix reloaded")
        );
    }

    #[test]
    fn tracks_match_by_id_then_by_any_artist_album_and_title() {
        let mut tracks = Tracks::default();
        tracks.by_mbid.insert("rec-1".into(), 1);
        tracks.insert("Daft Punk", "Discovery", "One More Time", 2);
        let find = |mbids, artists, title| {
            tracks.find(&Track {
                mbids,
                artists,
                album: "DISCOVERY",
                title,
                file: None,
            })
        };
        assert_eq!(find(vec!["x", "rec-1"], vec![], "?"), Some(1));
        assert_eq!(
            find(vec!["x"], vec!["Various", "daft punk"], "One more time!"),
            Some(2)
        );
        assert_eq!(find(vec![], vec!["Muse"], "One More Time"), None);
    }

    #[test]
    fn tracks_match_by_their_file_under_another_root_unless_it_is_ambiguous() {
        let mut tracks = Tracks::default();
        tracks.insert_file("/Volumes/Music/Daft Punk/Discovery/03 Digital Love.flac", 1);
        tracks.insert_file("/music/A/Greatest Hits/01 Intro.mp3", 2);
        tracks.insert_file("/music/B/Greatest Hits/01 Intro.mp3", 3);
        let find = |file| {
            tracks.find(&Track {
                file: Some(file),
                ..Track::default()
            })
        };
        assert_eq!(
            find("/data/Daft Punk/Discovery/03 Digital Love.flac"),
            Some(1)
        );
        assert_eq!(find("D:\\Music\\Discovery\\03 Digital Love.flac"), Some(1));
        assert_eq!(
            find("/data/Greatest Hits/01 Intro.mp3"),
            None,
            "two of Lithium's"
        );
        assert_eq!(find("03 Digital Love.flac"), None, "no folder");
    }
}
