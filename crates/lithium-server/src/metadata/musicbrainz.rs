//! MusicBrainz (artists, albums) and Cover Art Archive (album covers). No key; 1 request per second.

use std::collections::BTreeMap;

use anyhow::Result;
use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::{Http, Matched};

/// Search results below this score are not trusted.
const MIN_SCORE: i64 = 90;

#[derive(Deserialize, Default)]
struct ArtistSearch {
    artists: Vec<Artist>,
}

#[derive(Deserialize)]
struct Artist {
    id: String,
    name: String,
    #[serde(rename = "sort-name")]
    sort_name: Option<String>,
    #[serde(default)]
    aliases: Vec<Named>,
    score: Option<i64>,
    disambiguation: Option<String>,
    #[serde(rename = "life-span")]
    life_span: Option<LifeSpan>,
    #[serde(default)]
    genres: Vec<Named>,
    #[serde(default)]
    tags: Vec<Tag>,
}

/// A tag people voted for (MusicBrainz's genres are the curated ones among them).
#[derive(Deserialize)]
struct Tag {
    name: String,
    #[serde(default)]
    count: i64,
}

/// Tags with at most this many become genres when there is no curated genre.
const TAG_GENRES: usize = 5;

/// The curated genres, else the most voted tags.
fn genres_of(genres: Vec<Named>, mut tags: Vec<Tag>) -> Vec<String> {
    if !genres.is_empty() {
        return genres.into_iter().map(|g| g.name).collect();
    }
    tags.retain(|t| t.count > 0);
    tags.sort_by_key(|t| std::cmp::Reverse(t.count));
    tags.into_iter().take(TAG_GENRES).map(|t| t.name).collect()
}

#[derive(Deserialize)]
struct LifeSpan {
    begin: Option<String>,
}

#[derive(Deserialize)]
struct Named {
    name: String,
}

#[derive(Deserialize, Default)]
struct GroupSearch {
    #[serde(rename = "release-groups")]
    groups: Vec<ReleaseGroup>,
}

#[derive(Deserialize)]
struct ReleaseGroup {
    id: String,
    title: String,
    score: Option<i64>,
    #[serde(rename = "first-release-date")]
    first_release_date: Option<String>,
    #[serde(default)]
    genres: Vec<Named>,
    #[serde(default)]
    tags: Vec<Tag>,
    #[serde(rename = "artist-credit", default)]
    artist_credit: Vec<Credit>,
}

#[derive(Deserialize)]
struct Credit {
    name: String,
    #[serde(default)]
    joinphrase: String,
}

async fn get<T: DeserializeOwned>(
    http: &Http,
    path: &str,
    query: &[(&str, &str)],
) -> Result<Option<T>> {
    let request = http
        .client
        .get(format!("{}{path}", http.urls.musicbrainz_api))
        .query(&[("fmt", "json")])
        .query(query);
    http.json_limited(request, Some(&http.musicbrainz_limit))
        .await
}

/// A value for a quoted Lucene term.
pub fn quote(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

fn year_of(date: Option<&str>) -> Option<i64> {
    date.and_then(|d| d.get(..4)?.parse().ok())
}

fn artist_match(artist: Artist) -> Matched {
    Matched {
        overview: artist.disambiguation.filter(|d| !d.is_empty()),
        year: year_of(artist.life_span.as_ref().and_then(|l| l.begin.as_deref())),
        genres: genres_of(artist.genres, artist.tags),
        external_ids: BTreeMap::from([("musicbrainz".to_owned(), artist.id.clone())]),
        provider_id: artist.id,
        title: artist.name,
        ..Matched::default()
    }
}

fn album_match(http: &Http, group: ReleaseGroup) -> Matched {
    let artist: String = group
        .artist_credit
        .iter()
        .map(|c| format!("{}{}", c.name, c.joinphrase))
        .collect();
    Matched {
        artist: Some(artist).filter(|a| !a.is_empty()),
        poster_url: Some(format!(
            "{}/release-group/{}/front-500",
            http.urls.cover_art, group.id
        )),
        year: year_of(group.first_release_date.as_deref()),
        air_date: group.first_release_date.filter(|d| !d.is_empty()),
        genres: genres_of(group.genres, group.tags),
        external_ids: BTreeMap::from([("musicbrainz".to_owned(), group.id.clone())]),
        provider_id: group.id,
        title: group.title,
        ..Matched::default()
    }
}

/// Artists for a name, MusicBrainz's relevance (0–100) as their popularity.
pub async fn artist_candidates(http: &Http, name: &str) -> Result<Vec<Matched>> {
    let query = format!("artist:{}", quote(name));
    let search: ArtistSearch = get(http, "/artist", &[("query", &query), ("limit", "10")])
        .await?
        .unwrap_or_default();
    Ok(search
        .artists
        .into_iter()
        .map(|a| {
            let score = a.score.unwrap_or(100);
            Matched {
                popularity: score as f64,
                ..artist_match(a)
            }
        })
        .collect())
}

/// The artists a scan's tag names, as [`trusted`] results: an artist whose name, sort name or
/// an alias the tag gives first ("Pentatonix & Lang Lang") or reordered ("Ronson, Mark"). A
/// search hit on another word ("Pink" for Pink Floyd, "Artista desconhecido" for Oasis) isn't.
pub async fn tagged_artist(http: &Http, tag: &str) -> Result<Vec<Matched>> {
    use crate::library::parse::{artist_key, names_artist};
    let query = format!("artist:{}", quote(tag));
    let search: ArtistSearch = get(http, "/artist", &[("query", &query), ("limit", "10")])
        .await?
        .unwrap_or_default();
    let tagged = artist_key(tag);
    Ok(trusted(
        search
            .artists
            .into_iter()
            .filter(|a| {
                std::iter::once(&a.name)
                    .chain(&a.sort_name)
                    .chain(a.aliases.iter().map(|n| &n.name))
                    .any(|name| names_artist(&tagged, &artist_key(name)))
            })
            .map(|a| Matched {
                popularity: a.score.unwrap_or(100) as f64,
                ..artist_match(a)
            })
            .collect(),
    ))
}

/// Albums (release groups) by title, restricted to the artist's MusicBrainz id when known.
pub async fn album_candidates(
    http: &Http,
    title: &str,
    artist: &str,
    artist_mbid: Option<&str>,
) -> Result<Vec<Matched>> {
    let artist_term = match artist_mbid {
        Some(mbid) => format!("arid:{}", quote(mbid)),
        None => format!("artist:{}", quote(artist)),
    };
    let query = format!("releasegroup:{} AND {artist_term}", quote(title));
    let search: GroupSearch = get(
        http,
        "/release-group",
        &[("query", &query), ("limit", "10")],
    )
    .await?
    .unwrap_or_default();
    Ok(search
        .groups
        .into_iter()
        .map(|g| {
            let score = g.score.unwrap_or(100);
            Matched {
                popularity: score as f64,
                ..album_match(http, g)
            }
        })
        .collect())
}

/// Albums and EPs for free text (an album title, an artist, or both), most relevant first.
pub async fn search_albums(http: &Http, text: &str) -> Result<Vec<Matched>> {
    // Loose words, so "sia 1000 forms" finds the album by its title and its artist together.
    let words: String = text
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '\'' {
                c
            } else {
                ' '
            }
        })
        .collect();
    let words = words.split_whitespace().collect::<Vec<_>>().join(" ");
    if words.is_empty() {
        return Ok(Vec::new());
    }
    let query = format!(
        "(releasegroup:({words}) OR artist:({words})) AND (primarytype:album OR primarytype:ep)"
    );
    let search: GroupSearch = get(
        http,
        "/release-group",
        &[("query", &query), ("limit", "25")],
    )
    .await?
    .unwrap_or_default();
    Ok(search
        .groups
        .into_iter()
        .map(|g| {
            let score = g.score.unwrap_or(100);
            Matched {
                popularity: score as f64,
                ..album_match(http, g)
            }
        })
        .collect())
}

/// Candidates MusicBrainz itself trusts for automatic matching (relevance at least 90).
pub fn trusted(candidates: Vec<Matched>) -> Vec<Matched> {
    candidates
        .into_iter()
        .filter(|c| c.popularity >= MIN_SCORE as f64)
        .collect()
}

pub async fn artist(http: &Http, mbid: &str) -> Result<Option<Matched>> {
    let artist: Option<Artist> =
        get(http, &format!("/artist/{mbid}"), &[("inc", "genres+tags")]).await?;
    Ok(artist.map(artist_match))
}

pub async fn album(http: &Http, mbid: &str) -> Result<Option<Matched>> {
    let group: Option<ReleaseGroup> = get(
        http,
        &format!("/release-group/{mbid}"),
        &[("inc", "genres+tags+artist-credits")],
    )
    .await?;
    Ok(group.map(|g| album_match(http, g)))
}

/// An artist's albums and EPs, newest first.
pub async fn artist_albums(http: &Http, mbid: &str) -> Result<Vec<Matched>> {
    #[derive(Deserialize, Default)]
    struct Browse {
        #[serde(rename = "release-groups", default)]
        groups: Vec<ReleaseGroup>,
    }
    let found: Browse = get(
        http,
        "/release-group",
        &[("artist", mbid), ("type", "album|ep"), ("limit", "100")],
    )
    .await?
    .unwrap_or_default();
    let mut albums: Vec<Matched> = found
        .groups
        .into_iter()
        .map(|g| album_match(http, g))
        .collect();
    albums.sort_by(|a, b| b.air_date.cmp(&a.air_date));
    Ok(albums)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quoting_escapes_lucene_specials() {
        assert_eq!(quote("AC/DC"), "\"AC/DC\"");
        assert_eq!(quote(r#"Say "Hi" \o/"#), r#""Say \"Hi\" \\o/""#);
    }
}
