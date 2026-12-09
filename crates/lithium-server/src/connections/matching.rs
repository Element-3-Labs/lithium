//! Finding another app's tracks in Lithium: by MusicBrainz id, then by artist, album and title.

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
}

/// Lithium's tracks, ready to match another app's.
#[derive(Default)]
pub struct Tracks {
    by_mbid: HashMap<String, i64>,
    by_name: HashMap<(String, String, String), i64>,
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
        Ok(tracks)
    }

    pub fn insert(&mut self, artist: &str, album: &str, title: &str, id: i64) {
        self.by_name
            .insert((normal(artist), normal(album), normal(title)), id);
    }

    pub fn find(&self, track: &Track) -> Option<i64> {
        let by_id = track
            .mbids
            .iter()
            .find_map(|m| self.by_mbid.get(*m).copied());
        by_id.or_else(|| {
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
            })
        };
        assert_eq!(find(vec!["x", "rec-1"], vec![], "?"), Some(1));
        assert_eq!(
            find(vec!["x"], vec!["Various", "daft punk"], "One more time!"),
            Some(2)
        );
        assert_eq!(find(vec![], vec!["Muse"], "One More Time"), None);
    }
}
