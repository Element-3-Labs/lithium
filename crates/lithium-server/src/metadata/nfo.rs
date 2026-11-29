//! Kodi-format `.nfo` files (as written by Kodi, Jellyfin, Emby and tinyMediaManager). Read-only.

use std::path::Path;
use std::sync::LazyLock;

use quick_xml::Reader;
use quick_xml::events::Event;
use regex::Regex;

use super::details::{Credit, CreditRole, Details, MAX_ACTORS, PersonIds, Score};

/// NFOs larger than this are not media info.
const MAX_SIZE: u64 = 1024 * 1024;

static IMDB_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(tt\d{6,10})\b").unwrap());
static TMDB_URL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"themoviedb\.org/(?:movie|tv)/(\d+)").unwrap());

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Person {
    pub name: String,
    pub role: String,
    pub thumb: Option<String>,
    pub tmdb: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Nfo {
    pub title: Option<String>,
    pub year: Option<i64>,
    /// `premiered` (movies, shows) or `aired` (episodes), YYYY-MM-DD.
    pub date: Option<String>,
    pub plot: Option<String>,
    pub tagline: Option<String>,
    pub runtime: Option<i64>,
    pub certification: Option<String>,
    pub genres: Vec<String>,
    pub studios: Vec<String>,
    pub tmdb: Option<String>,
    pub imdb: Option<String>,
    pub tvdb: Option<String>,
    pub scores: Vec<Score>,
    pub actors: Vec<Person>,
    pub directors: Vec<Person>,
    pub writers: Vec<Person>,
}

/// Reads and parses an NFO; `None` (with a warning) when it can't be used.
pub fn read(path: &Path) -> Option<Nfo> {
    let size = std::fs::metadata(path).ok()?.len();
    if size > MAX_SIZE {
        tracing::warn!(path = %path.display(), size, "NFO too large; ignored");
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    let nfo = parse(&String::from_utf8_lossy(&bytes));
    if nfo.is_none() {
        tracing::warn!(path = %path.display(), "NFO not readable; ignored");
    }
    nfo
}

fn non_empty(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// "Rated PG-13", "US:PG-13 / DE:12", "PG" → "PG-13" / "PG".
fn certification(text: &str) -> Option<String> {
    let first = text.split('/').next()?.trim();
    let first = first.strip_prefix("Rated ").unwrap_or(first);
    let value = first.rsplit(':').next()?.trim();
    non_empty(value)
}

fn entity(name: &str) -> &'static str {
    match name {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        _ => "",
    }
}

/// Parses a Kodi NFO. A file holding only a URL yields its IMDb or TMDB id.
pub fn parse(text: &str) -> Option<Nfo> {
    let mut nfo = Nfo::default();
    if !text.trim_start().starts_with('<') {
        nfo.imdb = IMDB_ID.captures(text).map(|c| c[1].to_owned());
        nfo.tmdb = TMDB_URL.captures(text).map(|c| c[1].to_owned());
        return (nfo.imdb.is_some() || nfo.tmdb.is_some()).then_some(nfo);
    }
    let mut reader = Reader::from_str(text);
    // Element path from the root, the text gathered for the current element, and attributes
    // of interest (uniqueid type, rating name, tmdbid).
    let mut path: Vec<String> = Vec::new();
    let mut buffer = String::new();
    let mut unique_type = String::new();
    let mut rating = (String::new(), 10.0_f64, None::<f64>, None::<i64>);
    let mut person = Person::default();
    let mut root_seen = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                let attr = |key: &str| {
                    e.try_get_attribute(key).ok().flatten().and_then(|a| {
                        a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
                            .ok()
                            .map(|v| v.into_owned())
                    })
                };
                match (path.len(), name.as_str()) {
                    (0, root) => {
                        if !matches!(
                            root,
                            "movie" | "tvshow" | "episodedetails" | "musicvideo" | "artist"
                        ) {
                            return None;
                        }
                        root_seen = true;
                    }
                    (1, "uniqueid") => {
                        unique_type = attr("type").unwrap_or_default().to_lowercase()
                    }
                    (1, "actor") => person = Person::default(),
                    (1, "director" | "credits") => {
                        person = Person {
                            tmdb: attr("tmdbid"),
                            ..Person::default()
                        };
                    }
                    (2, "rating") => {
                        rating = (
                            attr("name").unwrap_or_default().to_lowercase(),
                            attr("max").and_then(|m| m.parse().ok()).unwrap_or(10.0),
                            None,
                            None,
                        );
                    }
                    _ => {}
                }
                path.push(name);
                buffer.clear();
            }
            Ok(Event::Text(e)) => buffer.push_str(&e.decode().unwrap_or_default()),
            Ok(Event::CData(e)) => buffer.push_str(&e.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(e)) => {
                if e.is_char_ref() {
                    if let Ok(Some(c)) = e.resolve_char_ref() {
                        buffer.push(c);
                    }
                } else {
                    buffer.push_str(entity(&e.decode().unwrap_or_default()));
                }
            }
            Ok(Event::End(_)) => {
                let text = std::mem::take(&mut buffer);
                let value = non_empty(&text);
                let segments: Vec<&str> = path.iter().map(String::as_str).collect();
                match segments.as_slice() {
                    [_, "title"] => nfo.title = value,
                    [_, "year"] => nfo.year = value.and_then(|v| v.parse().ok()),
                    [_, "premiered" | "aired"] => nfo.date = value.or(nfo.date.take()),
                    [_, "plot"] => nfo.plot = value,
                    [_, "outline"] => nfo.plot = nfo.plot.take().or(value),
                    [_, "tagline"] => nfo.tagline = value,
                    [_, "runtime"] => {
                        nfo.runtime = value.and_then(|v| v.parse().ok()).filter(|r| *r > 0)
                    }
                    [_, "mpaa" | "certification"] => {
                        nfo.certification = nfo
                            .certification
                            .take()
                            .or(value.as_deref().and_then(certification));
                    }
                    [_, "genre"] => nfo.genres.extend(value),
                    [_, "studio"] => nfo.studios.extend(value),
                    [_, "tmdbid"] => nfo.tmdb = nfo.tmdb.take().or(value),
                    [_, "imdbid"] => nfo.imdb = nfo.imdb.take().or(value),
                    [_, "id"] => match value {
                        Some(v) if v.starts_with("tt") => nfo.imdb = nfo.imdb.take().or(Some(v)),
                        Some(v) if v.chars().all(|c| c.is_ascii_digit()) => {
                            nfo.tvdb = nfo.tvdb.take().or(Some(v))
                        }
                        _ => {}
                    },
                    [_, "uniqueid"] => match unique_type.as_str() {
                        "tmdb" => nfo.tmdb = value,
                        "imdb" => nfo.imdb = value,
                        "tvdb" => nfo.tvdb = value,
                        _ => {}
                    },
                    [_, "ratings", "rating", "value"] => {
                        rating.2 = value.and_then(|v| v.parse().ok())
                    }
                    [_, "ratings", "rating", "votes"] => {
                        rating.3 = value.and_then(|v| v.replace([',', '.'], "").parse().ok());
                    }
                    [_, "ratings", "rating"] => {
                        let source = match rating.0.as_str() {
                            "themoviedb" | "tmdb" => Some("tmdb"),
                            "imdb" => Some("imdb"),
                            "metacritic" => Some("metacritic"),
                            "tomatometerallcritics" | "rottentomatoes" => Some("rotten_tomatoes"),
                            _ => None,
                        };
                        if let (Some(source), Some(value)) = (source, rating.2)
                            && value > 0.0
                        {
                            nfo.scores.push(Score {
                                source: source.into(),
                                value,
                                max: rating.1,
                                votes: rating.3,
                            });
                        }
                    }
                    [_, "actor", "name"] => person.name = value.unwrap_or_default(),
                    [_, "actor", "role"] => person.role = value.unwrap_or_default(),
                    [_, "actor", "thumb"] => person.thumb = value,
                    [_, "actor", "tmdbid"] => person.tmdb = value,
                    [_, "actor"] => {
                        if !person.name.is_empty() {
                            nfo.actors.push(std::mem::take(&mut person));
                        }
                    }
                    [_, "director"] | [_, "credits"] => {
                        person.name = value.unwrap_or_default();
                        if !person.name.is_empty() {
                            let list = if segments[1] == "director" {
                                &mut nfo.directors
                            } else {
                                &mut nfo.writers
                            };
                            list.push(std::mem::take(&mut person));
                        }
                    }
                    _ => {}
                }
                path.pop();
            }
            Ok(Event::Eof) => break,
            Err(_) => return None,
            _ => {}
        }
    }
    root_seen.then_some(nfo)
}

impl Nfo {
    /// The NFO as a details source (the first one: local info wins). The certification is
    /// filed under `region`, so it is picked first.
    pub fn details(&self, region: &str) -> Details {
        let person = |p: &Person, role: CreditRole, character: String| Credit {
            name: p.name.clone(),
            role,
            character,
            photo_url: p.thumb.clone().filter(|t| t.starts_with("http")),
            ids: PersonIds {
                tmdb: p.tmdb.clone(),
                ..PersonIds::default()
            },
        };
        let mut credits: Vec<Credit> = self
            .actors
            .iter()
            .take(MAX_ACTORS)
            .map(|a| person(a, CreditRole::Actor, a.role.clone()))
            .collect();
        credits.extend(
            self.directors
                .iter()
                .map(|d| person(d, CreditRole::Director, String::new())),
        );
        credits.extend(
            self.writers
                .iter()
                .map(|w| person(w, CreditRole::Writer, String::new())),
        );
        Details {
            runtime: self.runtime,
            tagline: self.tagline.clone(),
            studios: self.studios.clone(),
            scores: self.scores.clone(),
            credits,
            ratings: self
                .certification
                .iter()
                .map(|c| (region.to_owned(), c.clone()))
                .collect(),
        }
    }

    /// Provider ids for `external_ids`.
    pub fn ids(&self) -> Vec<(&'static str, String)> {
        [
            ("tmdb", &self.tmdb),
            ("imdb", &self.imdb),
            ("thetvdb", &self.tvdb),
        ]
        .into_iter()
        .filter_map(|(k, v)| v.clone().map(|v| (k, v)))
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TINY_MEDIA_MANAGER: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!--created on 2025-03-03 21:44:15 by tinyMediaManager 5.1.3 for PLEX-->
<movie>
  <title>Apollo 13</title>
  <originaltitle>Apollo 13</originaltitle>
  <sorttitle/>
  <year>1995</year>
  <ratings>
    <rating default="false" max="10" name="themoviedb">
      <value>7.4</value>
      <votes>5480</votes>
    </rating>
    <rating default="true" max="10" name="imdb"><value>7.7</value><votes>320,000</votes></rating>
  </ratings>
  <plot>The true story of technical troubles &amp; heroism.</plot>
  <outline>Short.</outline>
  <tagline>"Houston, we have a problem."</tagline>
  <runtime>140</runtime>
  <thumb aspect="poster">https://image.tmdb.org/t/p/original/9V6.jpg</thumb>
  <mpaa>PG</mpaa>
  <certification>PG</certification>
  <id>tt0112384</id>
  <tmdbid>568</tmdbid>
  <uniqueid default="false" type="tmdb">568</uniqueid>
  <uniqueid default="true" type="imdb">tt0112384</uniqueid>
  <uniqueid default="false" type="wikidata">Q106428</uniqueid>
  <premiered>1995-10-20</premiered>
  <genre>Drama</genre>
  <genre>History</genre>
  <studio>Imagine Entertainment</studio>
  <studio>Universal Pictures</studio>
  <credits tmdbid="7852">Jim Lovell</credits>
  <director tmdbid="6159">Ron Howard</director>
  <actor>
    <name>Tom Hanks</name>
    <role>Jim Lovell</role>
    <thumb>https://image.tmdb.org/t/p/h632/tom.jpg</thumb>
    <profile>https://www.themoviedb.org/person/31</profile>
    <tmdbid>31</tmdbid>
  </actor>
  <actor><name>Kevin Bacon</name><role>Jack Swigert</role></actor>
</movie>"#;

    #[test]
    fn reads_a_tiny_media_manager_movie() {
        let nfo = parse(TINY_MEDIA_MANAGER).unwrap();
        assert_eq!(nfo.title.as_deref(), Some("Apollo 13"));
        assert_eq!(nfo.year, Some(1995));
        assert_eq!(nfo.date.as_deref(), Some("1995-10-20"));
        assert_eq!(
            nfo.plot.as_deref(),
            Some("The true story of technical troubles & heroism.")
        );
        assert_eq!(
            nfo.tagline.as_deref(),
            Some("\"Houston, we have a problem.\"")
        );
        assert_eq!(nfo.runtime, Some(140));
        assert_eq!(nfo.certification.as_deref(), Some("PG"));
        assert_eq!(
            (
                nfo.tmdb.as_deref(),
                nfo.imdb.as_deref(),
                nfo.tvdb.as_deref()
            ),
            (Some("568"), Some("tt0112384"), None)
        );
        assert_eq!(nfo.genres, ["Drama", "History"]);
        assert_eq!(nfo.studios, ["Imagine Entertainment", "Universal Pictures"]);
        assert_eq!(
            nfo.scores,
            [
                Score {
                    source: "tmdb".into(),
                    value: 7.4,
                    max: 10.0,
                    votes: Some(5480)
                },
                Score {
                    source: "imdb".into(),
                    value: 7.7,
                    max: 10.0,
                    votes: Some(320000)
                },
            ]
        );
        assert_eq!(
            nfo.actors[0],
            Person {
                name: "Tom Hanks".into(),
                role: "Jim Lovell".into(),
                thumb: Some("https://image.tmdb.org/t/p/h632/tom.jpg".into()),
                tmdb: Some("31".into())
            }
        );
        assert_eq!(nfo.actors[1].name, "Kevin Bacon");
        assert_eq!(
            nfo.directors[0],
            Person {
                name: "Ron Howard".into(),
                tmdb: Some("6159".into()),
                ..Person::default()
            }
        );
        assert_eq!(nfo.writers[0].name, "Jim Lovell");

        let details = nfo.details("US");
        assert_eq!(details.ratings, [("US".to_owned(), "PG".to_owned())]);
        let roles: Vec<_> = details
            .credits
            .iter()
            .map(|c| (c.name.as_str(), c.role))
            .collect();
        assert_eq!(
            roles,
            [
                ("Tom Hanks", CreditRole::Actor),
                ("Kevin Bacon", CreditRole::Actor),
                ("Ron Howard", CreditRole::Director),
                ("Jim Lovell", CreditRole::Writer)
            ]
        );
        assert_eq!(details.credits[0].ids.tmdb.as_deref(), Some("31"));
    }

    #[test]
    fn shows_episodes_and_odd_files() {
        let show = parse("<tvshow><title>Breaking Bad</title><uniqueid type=\"tvdb\">81189</uniqueid><mpaa>Rated TV-MA</mpaa></tvshow>").unwrap();
        assert_eq!(
            (show.tvdb.as_deref(), show.certification.as_deref()),
            (Some("81189"), Some("TV-MA"))
        );
        let legacy = parse("<tvshow><id>81189</id></tvshow>").unwrap();
        assert_eq!(legacy.tvdb.as_deref(), Some("81189"));
        let episode = parse("<episodedetails><title>Pilot</title><aired>2008-01-20</aired><plot>It begins.</plot></episodedetails>").unwrap();
        assert_eq!(
            (episode.title.as_deref(), episode.date.as_deref()),
            (Some("Pilot"), Some("2008-01-20"))
        );
        assert_eq!(
            parse("<movie><mpaa>US:PG-13 / DE:12</mpaa></movie>")
                .unwrap()
                .certification
                .as_deref(),
            Some("PG-13")
        );

        let url = parse("https://www.imdb.com/title/tt0133093/\n").unwrap();
        assert_eq!(url.imdb.as_deref(), Some("tt0133093"));
        assert_eq!(
            parse("https://www.themoviedb.org/movie/603")
                .unwrap()
                .tmdb
                .as_deref(),
            Some("603")
        );
        assert_eq!(parse("<html><body>not media</body></html>"), None);
        assert_eq!(parse("<movie><title>Broken</movie>"), None);
        assert_eq!(parse("hello"), None);
    }
}
