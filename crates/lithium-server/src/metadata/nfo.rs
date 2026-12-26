//! Kodi-format `.nfo` files (as written by Kodi, Jellyfin, Emby and tinyMediaManager): read, and
//! for a match an admin fixed, written (`ids_nfo`) or updated in place (`set_ids`). A title added
//! by hand gets one of its own (`write`).

use std::path::Path;
use std::sync::LazyLock;

use quick_xml::Reader;
use quick_xml::events::Event;
use regex::Regex;

use super::details::{Credit, CreditRole, Details, MAX_ACTORS, PersonIds, Score};

/// Marks an NFO written for a title described by hand when it was imported. It counts as the
/// owner's (read back, never replaced by a provider's info), and hand edits in the app update it.
pub const ADDED: &str = "<!-- Added in Lithium -->";

/// NFOs larger than this are not media info.
pub const MAX_SIZE: u64 = 1024 * 1024;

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
    pub tvmaze: Option<String>,
    /// MusicBrainz artist id (`artist.nfo`) or release-group id (`album.nfo`).
    pub musicbrainz: Option<String>,
    pub scores: Vec<Score>,
    pub actors: Vec<Person>,
    pub directors: Vec<Person>,
    pub writers: Vec<Person>,
    /// `lockdata`, as Jellyfin and Emby write it: no provider is to be asked about this title.
    pub locked: bool,
}

/// Reads and parses an NFO; `None` (with a warning) when it can't be used.
pub fn read(fs: &crate::share::Blocking, path: &Path) -> Option<Nfo> {
    let size = fs.stat(path).ok()?.size;
    if size > MAX_SIZE {
        tracing::warn!(path = %path.display(), size, "NFO too large; ignored");
        return None;
    }
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut fs.open(path).ok()?, &mut bytes).ok()?;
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
                            "movie"
                                | "tvshow"
                                | "episodedetails"
                                | "musicvideo"
                                | "artist"
                                | "album"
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
                    [_, "lockdata"] => {
                        nfo.locked = value.is_some_and(|v| v.eq_ignore_ascii_case("true"))
                    }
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
                        "tvmaze" => nfo.tvmaze = value,
                        _ => {}
                    },
                    [_, "musicbrainzartistid" | "musicbrainzreleasegroupid"] => {
                        nfo.musicbrainz = nfo.musicbrainz.take().or(value)
                    }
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
            trailer: None,
            collection: None,
        }
    }

    /// Provider ids for `external_ids`.
    pub fn ids(&self) -> Vec<(&'static str, String)> {
        [
            ("tmdb", &self.tmdb),
            ("imdb", &self.imdb),
            ("thetvdb", &self.tvdb),
            ("tvmaze", &self.tvmaze),
            ("musicbrainz", &self.musicbrainz),
        ]
        .into_iter()
        .filter_map(|(k, v)| v.clone().map(|v| (k, v)))
        .collect()
    }
}

/// Top-level elements holding ids, replaced when a match is fixed.
const ID_ELEMENTS: [&str; 6] = [
    "uniqueid",
    "tmdbid",
    "imdbid",
    "id",
    "musicbrainzartistid",
    "musicbrainzreleasegroupid",
];

/// XML lines for `ids` (as in `external_ids`: tmdb, imdb, thetvdb, tvmaze, musicbrainz) under
/// root `root`, indented by `indent`, the first one the default.
fn id_lines(root: &str, ids: &[(String, String)], indent: &str, newline: &str) -> String {
    let mut out = String::new();
    let mut first = true;
    for (kind, value) in ids {
        let value = escape(value);
        let line = match kind.as_str() {
            "musicbrainz" if root == "artist" => {
                format!("<musicbrainzartistid>{value}</musicbrainzartistid>")
            }
            "musicbrainz" if root == "album" => {
                format!("<musicbrainzreleasegroupid>{value}</musicbrainzreleasegroupid>")
            }
            "musicbrainz" => continue,
            kind => {
                let kind = if kind == "thetvdb" { "tvdb" } else { kind };
                let line =
                    format!("<uniqueid type=\"{kind}\" default=\"{first}\">{value}</uniqueid>");
                first = false;
                line
            }
        };
        out.push_str(newline);
        out.push_str(indent);
        out.push_str(&line);
    }
    out
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// A small NFO with only the title, year and ids: what keeps a fixed match when the library
/// doesn't write full NFOs. `root` is `movie`, `tvshow`, `artist` or `album`.
pub fn ids_nfo(root: &str, title: &str, year: Option<i64>, ids: &[(String, String)]) -> String {
    let year = year
        .map(|y| format!("\n  <year>{y}</year>"))
        .unwrap_or_default();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<!-- Match chosen in Lithium -->\n<{root}>\n  <title>{}</title>{year}{}\n</{root}>\n",
        escape(title),
        id_lines(root, ids, "  ", "\n")
    )
}

/// The NFO of a title described by hand: `nfo`'s texts, then `more` elements (an episode's
/// numbers, an album's artist), locked so no provider replaces it. `root` as in [`ids_nfo`], or
/// `episodedetails` or `musicvideo`.
pub fn write(root: &str, nfo: &Nfo, more: &[(&str, String)]) -> String {
    let mut lines: Vec<(&str, String)> = Vec::new();
    let mut line = |name, value: Option<String>| {
        if let Some(value) = value.filter(|v| !v.is_empty()) {
            lines.push((name, value));
        }
    };
    line("title", nfo.title.clone());
    line("year", nfo.year.map(|y| y.to_string()));
    line("plot", nfo.plot.clone());
    line("tagline", nfo.tagline.clone());
    let date = if root == "episodedetails" {
        "aired"
    } else {
        "premiered"
    };
    line(date, nfo.date.clone());
    for genre in &nfo.genres {
        line("genre", Some(genre.clone()));
    }
    for studio in &nfo.studios {
        line("studio", Some(studio.clone()));
    }
    for (name, value) in more {
        line(name, Some(value.clone()));
    }
    line("lockdata", Some("true".into()));
    let body: String = lines
        .iter()
        .map(|(name, value)| format!("  <{name}>{}</{name}>\n", escape(value)))
        .collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n{ADDED}\n<{root}>\n{body}</{root}>\n"
    )
}

/// The owner's NFO with its top-level ids replaced by `ids`; every other byte as it was.
/// `None` when it isn't NFO XML (a plain-text NFO, or unreadable): it is then left alone.
pub fn set_ids(text: &str, ids: &[(String, String)]) -> Option<String> {
    if !text.trim_start().starts_with('<') {
        return None;
    }
    let mut reader = Reader::from_str(text);
    let mut depth = 0usize;
    let mut root = String::new();
    let mut after_root_start = None;
    let mut open: Option<usize> = None;
    let mut spans: Vec<(usize, usize)> = Vec::new();
    loop {
        let before = reader.buffer_position() as usize;
        let event = reader.read_event().ok()?;
        let name = |e: &quick_xml::events::BytesStart| {
            String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase()
        };
        match event {
            Event::Start(e) => {
                depth += 1;
                if depth == 1 {
                    root = name(&e);
                    after_root_start = Some(reader.buffer_position() as usize);
                } else if depth == 2 && ID_ELEMENTS.contains(&name(&e).as_str()) {
                    open = Some(before);
                }
            }
            Event::Empty(e) if depth == 1 && ID_ELEMENTS.contains(&name(&e).as_str()) => {
                spans.push((before, reader.buffer_position() as usize));
            }
            Event::End(_) => {
                if depth == 2
                    && let Some(start) = open.take()
                {
                    spans.push((start, reader.buffer_position() as usize));
                }
                depth = depth.checked_sub(1)?;
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if !matches!(
        root.as_str(),
        "movie" | "tvshow" | "episodedetails" | "musicvideo" | "artist" | "album"
    ) {
        return None;
    }
    let insert_at = after_root_start?;
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let bytes = text.as_bytes();
    // Each id element with its line's indentation and line break, so no blank lines remain.
    let widen = |(start, end): (usize, usize)| {
        let mut s = start;
        while s > 0 && matches!(bytes[s - 1], b' ' | b'\t') {
            s -= 1;
        }
        let mut e = end;
        while e < bytes.len() && matches!(bytes[e], b' ' | b'\t') {
            e += 1;
        }
        if text[e..].starts_with("\r\n") {
            e += 2;
        } else if text[e..].starts_with('\n') {
            e += 1;
        }
        (s, e)
    };
    let mut out = String::with_capacity(text.len() + 200);
    let mut at = 0;
    out.push_str(&text[..insert_at]);
    out.push_str(&id_lines(&root, ids, "  ", newline));
    at = at.max(insert_at);
    for (start, end) in spans.into_iter().map(widen) {
        let start = start.max(at);
        out.push_str(&text[at..start]);
        at = end.max(at);
    }
    out.push_str(&text[at..]);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_written_reads_back() {
        let nfo = Nfo {
            title: Some("L'été <en> \"mer\" & co".into()),
            year: Some(2019),
            date: Some("2019-07-01".into()),
            plot: Some("Line one\nline two & three".into()),
            tagline: Some("À l'eau".into()),
            genres: vec!["Documentary".into(), "Nature & sea".into()],
            studios: vec!["Us".into()],
            locked: true,
            ..Nfo::default()
        };
        for root in ["movie", "tvshow", "episodedetails", "musicvideo", "album"] {
            let xml = write(root, &nfo, &[("season", "1".into())]);
            assert!(xml.contains(ADDED) && xml.contains("<season>1</season>"));
            assert_eq!(parse(&xml).unwrap(), nfo, "{root}");
        }
    }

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

    #[test]
    fn a_fix_replaces_only_the_top_level_ids_of_the_owners_nfo() {
        let owner = "<?xml version=\"1.0\"?>\n<movie>\n  <title>SEVEN</title>\n  <plot>My own words &amp; notes.</plot>\n  <uniqueid type=\"tmdb\" default=\"true\">2020</uniqueid>\n  <tmdbid>2020</tmdbid>\n  <actor>\n    <name>Someone</name>\n    <tmdbid>42</tmdbid>\n  </actor>\n  <id/>\n</movie>\n";
        let ids = vec![
            ("tmdb".to_owned(), "807".to_owned()),
            ("imdb".to_owned(), "tt0114369".to_owned()),
        ];
        let fixed = set_ids(owner, &ids).unwrap();
        assert_eq!(
            fixed,
            "<?xml version=\"1.0\"?>\n<movie>\n  <uniqueid type=\"tmdb\" default=\"true\">807</uniqueid>\n  <uniqueid type=\"imdb\" default=\"false\">tt0114369</uniqueid>\n  <title>SEVEN</title>\n  <plot>My own words &amp; notes.</plot>\n  <actor>\n    <name>Someone</name>\n    <tmdbid>42</tmdbid>\n  </actor>\n</movie>\n"
        );
        let read = parse(&fixed).unwrap();
        assert_eq!(
            (read.tmdb.as_deref(), read.imdb.as_deref()),
            (Some("807"), Some("tt0114369"))
        );
        assert_eq!(read.plot.as_deref(), Some("My own words & notes."));
    }

    #[test]
    fn windows_line_endings_and_nfos_without_ids() {
        let fixed = set_ids(
            "<tvshow>\r\n  <title>Dark</title>\r\n</tvshow>",
            &[("tvmaze".into(), "17861".into())],
        )
        .unwrap();
        assert_eq!(
            fixed,
            "<tvshow>\r\n  <uniqueid type=\"tvmaze\" default=\"true\">17861</uniqueid>\r\n  <title>Dark</title>\r\n</tvshow>"
        );
        assert_eq!(parse(&fixed).unwrap().tvmaze.as_deref(), Some("17861"));
        // Plain-text NFOs (just a link) and other XML are left alone.
        assert_eq!(set_ids("https://www.imdb.com/title/tt0114369/", &[]), None);
        assert_eq!(set_ids("<html><body/></html>", &[]), None);
    }

    #[test]
    fn ids_only_nfos_read_back_for_movies_and_albums() {
        let movie = ids_nfo(
            "movie",
            "Se7en & Co",
            Some(1995),
            &[("tmdb".into(), "807".into())],
        );
        let read = parse(&movie).unwrap();
        assert_eq!(
            (read.title.as_deref(), read.year, read.tmdb.as_deref()),
            (Some("Se7en & Co"), Some(1995), Some("807"))
        );
        let album = ids_nfo(
            "album",
            "Discovery",
            None,
            &[(
                "musicbrainz".into(),
                "48117b90-a16e-34ca-a514-19c702df1158".into(),
            )],
        );
        assert!(
            album.contains("<musicbrainzreleasegroupid>48117b90"),
            "{album}"
        );
        assert_eq!(
            parse(&album).unwrap().musicbrainz.as_deref(),
            Some("48117b90-a16e-34ca-a514-19c702df1158")
        );
    }
}
