//! Naming templates: how imported (and organized) files are named and laid out in a library.
//!
//! A template is a path: `/` separates folders, the last part is the file name (no extension).
//! - `{owner.value}` is a value, named by whose it is (see [`TOKENS`]): `{movie.title}`,
//!   `{show.title}`, `{episode.number}`, `{track.title}`, `{release.quality}`, `{ids.tmdb}`…
//!   Each kind of template takes its own (movie, show or album) plus `release.*` and `ids.*`.
//!   The older names (`{title}`, `{season}`, `{quality}`…) still read, as their new ones.
//! - `{season.number:1}` sets the digits of a number (two by default; one for a disc).
//! - `[ … ]` is kept only when every token inside it has a value: `{movie.title}[ ({movie.year})]`.
//! - `{{`, `}}`, `[[` and `]]` are literal braces and brackets: `{{tmdb-{ids.tmdb}}}`.

use std::collections::BTreeMap;
use std::path::Path;

use super::{quality, release};
use crate::library::parse;

/// File names are kept well under the usual 255-byte limit.
pub const MAX_NAME_BYTES: usize = 180;

/// Every token, and the kinds of template it belongs to (`*`: every kind).
pub const TOKENS: &[(&str, &str)] = &[
    ("movie.title", "movie"),
    ("movie.year", "movie"),
    ("show.title", "show"),
    ("show.year", "show"),
    ("season.number", "show"),
    ("episode.number", "show"),
    ("episode.range", "show"),
    ("episode.title", "show"),
    ("artist.name", "album"),
    ("album.title", "album"),
    ("album.year", "album"),
    ("disc.number", "album"),
    ("track.number", "album"),
    ("track.title", "album"),
    ("release.quality", "*"),
    ("release.resolution", "*"),
    ("release.source", "*"),
    ("release.edition", "*"),
    ("ids.tmdb", "*"),
    ("ids.imdb", "*"),
    ("ids.tvdb", "*"),
    ("ids.tvmaze", "*"),
    ("ids.musicbrainz", "*"),
];
/// The tokens that are numbers: their digits can be set.
const NUMBERS: &[&str] = &[
    "season.number",
    "episode.number",
    "episode.range",
    "disc.number",
    "track.number",
];

/// The older names, as their new ones (a movie's `{title}` is `{movie.title}`, a show's `{show.title}`).
fn alias(name: &str, kind: Option<&str>) -> Option<&'static str> {
    let show = kind == Some("show");
    Some(match name {
        "title" if show => "show.title",
        "year" if show => "show.year",
        "title" => "movie.title",
        "year" => "movie.year",
        "show" => "show.title",
        "season" => "season.number",
        "episode" => "episode.number",
        "episodes" => "episode.range",
        "episode_title" => "episode.title",
        "quality" => "release.quality",
        "resolution" => "release.resolution",
        "source" => "release.source",
        "edition" => "release.edition",
        "tmdb" => "ids.tmdb",
        "imdb" => "ids.imdb",
        "tvdb" => "ids.tvdb",
        "tvmaze" => "ids.tvmaze",
        _ => return None,
    })
}

/// What a kind of template is called, in errors.
fn kind_label(kind: &str) -> &'static str {
    match kind {
        "movie" => "movies",
        "show" => "episodes",
        _ => "tracks",
    }
}

/// What a template's tokens are filled with.
#[derive(Debug, Clone, Default)]
pub struct Naming {
    /// The movie's, the show's or the album's title.
    pub title: String,
    /// The movie's, the show's or the album's year.
    pub year: Option<i64>,
    /// Albums: the artist, and the track (disc, number, title).
    pub artist: Option<String>,
    pub disc: Option<i64>,
    pub track: Option<i64>,
    pub track_title: Option<String>,
    pub season: Option<i64>,
    /// Every episode in the file; the first is `{episode}`.
    pub episodes: Vec<i64>,
    pub episode_title: Option<String>,
    /// "Blu-ray 1080p", "1080p", "Blu-ray", "Extended", or empty when unknown.
    pub quality: String,
    pub resolution: String,
    pub source: String,
    pub edition: String,
    /// Provider ids: tmdb, imdb, tvdb, tvmaze.
    pub ids: BTreeMap<String, String>,
}

impl Naming {
    /// Quality, resolution, source and edition, read from a release or file name.
    pub fn with_release(mut self, name: &str) -> Self {
        let info = release::parse(name);
        let id = quality::of(&info);
        self.quality = if id == "unknown" {
            String::new()
        } else {
            quality::label(id)
        };
        self.resolution = info.resolution.unwrap_or_default();
        self.source = info
            .source
            .as_deref()
            .map(source_label)
            .unwrap_or_default()
            .into();
        self.edition = info.edition.unwrap_or_default();
        self
    }

    fn value(&self, token: &str, width: Option<usize>) -> String {
        let number = |n: i64| format!("{n:0width$}", width = width.unwrap_or(2));
        match token {
            "movie.title" | "show.title" | "album.title" => self.title.clone(),
            "movie.year" | "show.year" | "album.year" => {
                self.year.map(|y| y.to_string()).unwrap_or_default()
            }
            "artist.name" => self.artist.clone().unwrap_or_default(),
            "disc.number" => self
                .disc
                .map(|d| format!("{d:0width$}", width = width.unwrap_or(1)))
                .unwrap_or_default(),
            "track.number" => self.track.map(number).unwrap_or_default(),
            "track.title" => self.track_title.clone().unwrap_or_default(),
            "season.number" => self.season.map(number).unwrap_or_default(),
            "episode.number" => self
                .episodes
                .first()
                .copied()
                .map(number)
                .unwrap_or_default(),
            "episode.range" => match (self.episodes.first(), self.episodes.last()) {
                (Some(&first), Some(&last)) if last != first => {
                    format!("{}-{}", number(first), number(last))
                }
                (Some(&first), _) => number(first),
                _ => String::new(),
            },
            "episode.title" => self.episode_title.clone().unwrap_or_default(),
            "release.quality" => self.quality.clone(),
            "release.resolution" => self.resolution.clone(),
            "release.source" => self.source.clone(),
            "release.edition" => self.edition.clone(),
            id => id
                .strip_prefix("ids.")
                .and_then(|id| self.ids.get(id))
                .cloned()
                .unwrap_or_default(),
        }
    }
}

fn source_label(source: &str) -> &'static str {
    match source {
        "bluray" => "Blu-ray",
        "remux" => "Remux",
        "webdl" => "WEB-DL",
        "webrip" => "WEBRip",
        "hdtv" => "HDTV",
        "dvd" => "DVD",
        "cam" => "CAM",
        _ => "",
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Piece {
    Text(String),
    Token {
        name: String,
        width: Option<usize>,
    },
    /// Kept only when every token inside has a value.
    Optional(Vec<Piece>),
}

/// Reads one path part of a template. With a `kind`, a token of another kind is refused.
fn pieces(part: &str, kind: Option<&str>) -> Result<Vec<Piece>, String> {
    let chars: Vec<char> = part.chars().collect();
    let mut stack: Vec<Vec<Piece>> = vec![Vec::new()];
    let mut text = String::new();
    let flush = |text: &mut String, stack: &mut Vec<Vec<Piece>>| {
        if !text.is_empty() {
            stack
                .last_mut()
                .expect("stack")
                .push(Piece::Text(std::mem::take(text)));
        }
    };
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let doubled = chars.get(i + 1) == Some(&c);
        match c {
            '{' | '}' | '[' | ']' if doubled => {
                text.push(c);
                i += 2;
                continue;
            }
            '{' => {
                let end = chars[i + 1..]
                    .iter()
                    .position(|&c| c == '}')
                    .ok_or("a { without its }")?;
                let inner: String = chars[i + 1..i + 1 + end].iter().collect();
                let (name, width) = match inner.split_once(':') {
                    Some((name, width)) => (name.trim(), Some(width.trim())),
                    None => (inner.trim(), None),
                };
                let name = match TOKENS.iter().find(|(t, _)| *t == name) {
                    Some((t, _)) => *t,
                    None => alias(name, kind).ok_or_else(|| format!("unknown {{{name}}}"))?,
                };
                if let Some(kind) = kind
                    && let Some((_, owner)) = TOKENS.iter().find(|(t, _)| *t == name)
                    && *owner != "*"
                    && *owner != kind
                {
                    return Err(format!(
                        "{{{name}}} is for {}, not {}",
                        kind_label(owner),
                        kind_label(kind)
                    ));
                }
                let width = match width {
                    None => None,
                    Some(w) if NUMBERS.contains(&name) => match w.parse::<usize>() {
                        Ok(n @ 1..=4) => Some(n),
                        _ => return Err(format!("{{{name}:{w}}}: use 1 to 4 digits")),
                    },
                    Some(_) => return Err(format!("{{{name}}} has no digits to set")),
                };
                flush(&mut text, &mut stack);
                stack.last_mut().expect("stack").push(Piece::Token {
                    name: name.to_owned(),
                    width,
                });
                i += end + 2;
                continue;
            }
            '}' => return Err("a } without its { (write }} for a brace)".into()),
            '[' => {
                flush(&mut text, &mut stack);
                stack.push(Vec::new());
            }
            ']' => {
                if stack.len() == 1 {
                    return Err("a ] without its [ (write ]] for a bracket)".into());
                }
                flush(&mut text, &mut stack);
                let inner = stack.pop().expect("stack");
                stack
                    .last_mut()
                    .expect("stack")
                    .push(Piece::Optional(inner));
            }
            c => text.push(c),
        }
        i += 1;
    }
    flush(&mut text, &mut stack);
    if stack.len() > 1 {
        return Err("a [ without its ]".into());
    }
    Ok(stack.pop().expect("stack"))
}

/// `None` when `strict` and a token is empty (an optional section is then dropped).
fn fill(pieces: &[Piece], naming: &Naming, strict: bool) -> Option<String> {
    let mut out = String::new();
    for piece in pieces {
        match piece {
            Piece::Text(text) => out.push_str(text),
            Piece::Token { name, width } => {
                let value = naming.value(name, *width);
                if value.is_empty() && strict {
                    return None;
                }
                out.push_str(&value);
            }
            Piece::Optional(inner) => out.push_str(&fill(inner, naming, true).unwrap_or_default()),
        }
    }
    Some(out)
}

/// Empty values outside `[ ]` leave "()" or dangling " - " behind.
fn tidy(filled: &str) -> String {
    let mut tidy = filled.replace("()", "");
    while tidy.contains(" -  - ") || tidy.contains("  ") {
        tidy = tidy.replace(" -  - ", " - ").replace("  ", " ");
    }
    tidy.trim()
        .trim_start_matches("- ")
        .trim_end_matches(" -")
        .trim_end_matches('-')
        .trim()
        .to_owned()
}

/// Checks a template before it's saved: a relative path of at most 5 parts, without `\`, `.` or
/// `..` parts, and with known tokens of its `kind` (`movie`, `show` or `album`).
pub fn check_template(template: &str, kind: &str) -> Result<(), String> {
    if template.len() > 200 {
        return Err("a template is at most 200 characters".into());
    }
    if template.contains('\\') {
        return Err("use / to separate folders, not \\".into());
    }
    if template.starts_with('/') {
        return Err("a template is a path inside the library: don't start it with /".into());
    }
    let parts: Vec<&str> = template.split('/').collect();
    if parts.len() > 5 {
        return Err("a template has at most 4 folders".into());
    }
    if parts.iter().any(|p| matches!(p.trim(), "" | "." | "..")) {
        return Err("every folder in a template needs a name (no empty, . or .. parts)".into());
    }
    for part in parts {
        pieces(part, Some(kind))?;
    }
    Ok(())
}

/// Fills a template into path parts: its folders, then the file name (without extension).
/// A folder part that fills to nothing is dropped; each part is a safe name on its own.
/// A template that doesn't read (saved before a rule existed) is used as plain text.
pub fn render(template: &str, naming: &Naming) -> Vec<String> {
    let parts: Vec<&str> = template.split('/').collect();
    let last = parts.len() - 1;
    parts
        .iter()
        .enumerate()
        .filter_map(|(i, part)| {
            let filled = match pieces(part, None) {
                Ok(pieces) => fill(&pieces, naming, false).unwrap_or_default(),
                Err(_) => (*part).to_owned(),
            };
            let filled = tidy(&filled);
            (i == last || !filled.is_empty()).then(|| sanitize(&filled))
        })
        .collect()
}

/// A safe file or folder name: no path separators, reserved or control characters; at most 180 bytes.
pub fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| {
            !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()
        })
        .collect();
    let mut cleaned = cleaned.trim().trim_matches('.').trim().to_owned();
    while cleaned.len() > MAX_NAME_BYTES {
        cleaned.pop();
    }
    if cleaned.is_empty() {
        "Untitled".into()
    } else {
        cleaned
    }
}

/// The folders and file stem (inside the library) a template gives: a template without folders
/// goes in Lithium's usual folders ("Title (Year)/", "Show/Season NN/").
pub fn library_parts(template: &str, naming: &Naming, kind: &str) -> Vec<String> {
    let mut parts = render(template, naming);
    if template.contains('/') {
        return parts;
    }
    if kind == "album" {
        // Artist/Album (Year), like a download without a template.
        let album = match naming.year {
            Some(year) => format!("{} ({year})", naming.title),
            None => naming.title.clone(),
        };
        let mut folders = vec![
            sanitize(naming.artist.as_deref().unwrap_or("Unknown Artist")),
            sanitize(&album),
        ];
        folders.append(&mut parts);
        return folders;
    }
    let mut folders = vec![sanitize(&match (kind, naming.year) {
        ("movie", Some(year)) => format!("{} ({year})", naming.title),
        _ => naming.title.clone(),
    })];
    match (kind, naming.season) {
        ("show", Some(0)) => folders.push("Specials".into()),
        ("show", Some(season)) => folders.push(format!("Season {season:02}")),
        _ => {}
    }
    folders.append(&mut parts);
    folders
}

/// The path (inside the library) a template gives a `.mkv` file, as the scanner sees it.
pub fn library_path(template: &str, naming: &Naming, kind: &str) -> String {
    format!("{}.mkv", library_parts(template, naming, kind).join("/"))
}

/// Whether the scanner would recognize a file at `path` (inside the library) as this movie or
/// episode. Organizing and naming never put files where they'd vanish from the library.
pub fn recognized(path: &str, naming: &Naming, kind: &str) -> bool {
    let path = Path::new(path);
    if kind == "movie" {
        let movie = parse::parse_movie(path);
        return parse::normalize(&movie.title) == parse::normalize(&naming.title)
            && (movie.year.is_none() || movie.year == naming.year);
    }
    parse::parse_episode(path).is_some_and(|e| {
        let show = parse::show_title(&e.show);
        Some(e.season) == naming.season
            && naming.episodes.first() == Some(&e.episode)
            && (parse::normalize(&show.title) == parse::normalize(&naming.title)
                || parse::normalize(&e.show) == parse::normalize(&naming.title))
            && (show.year.is_none() || show.year == naming.year)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn episode() -> Naming {
        Naming {
            title: "Breaking Bad".into(),
            year: Some(2008),
            season: Some(1),
            episodes: vec![2],
            episode_title: Some("Cat's in the Bag".into()),
            ids: BTreeMap::from([("tvdb".into(), "81189".into())]),
            ..Naming::default()
        }
        .with_release("Breaking.Bad.S01E02.720p.HDTV.x264.mkv")
    }

    fn movie() -> Naming {
        Naming {
            title: "Dune".into(),
            year: Some(2021),
            ids: BTreeMap::from([("tmdb".into(), "438631".into())]),
            ..Naming::default()
        }
        .with_release("Dune.2021.Extended.2160p.BluRay.x265")
    }

    #[test]
    fn templates_fill_and_tidy() {
        assert_eq!(
            render(super::super::torrents::DEFAULT_EPISODE_TEMPLATE, &episode()),
            ["Breaking Bad", "Season 01", "E02 Cat's in the Bag"]
        );
        assert_eq!(
            render(
                "{show} - S{season}E{episode} - {episode_title} - {quality}",
                &episode()
            ),
            ["Breaking Bad - S01E02 - Cat's in the Bag - HDTV 720p"]
        );
        let untitled = Naming {
            title: "Alien: Romulus".into(),
            ..Naming::default()
        };
        // No year: no empty "()" left in the folder or the file.
        assert_eq!(
            render(super::super::torrents::DEFAULT_MOVIE_TEMPLATE, &untitled),
            ["Alien Romulus", "Alien Romulus"]
        );
    }

    #[test]
    fn templates_make_folders() {
        assert_eq!(
            render(
                "{show}/season {season}/{episode} - {episode_title}",
                &episode()
            ),
            ["Breaking Bad", "season 01", "02 - Cat's in the Bag"]
        );
        assert_eq!(
            render("{show}/{season}/E{episode} {episode_title}", &episode()),
            ["Breaking Bad", "01", "E02 Cat's in the Bag"]
        );
        // A folder that fills to nothing is dropped; a title can't add a folder.
        let acdc = Naming {
            title: "AC/DC: Live".into(),
            ..Naming::default()
        };
        assert_eq!(
            render("{quality}/{title} ({year})/{title}", &acdc),
            ["ACDC Live", "ACDC Live"]
        );
    }

    #[test]
    fn tokens_digits_sections_and_ids() {
        assert_eq!(
            render("{show} {season:1}x{episode:3}", &episode()),
            ["Breaking Bad 1x002"]
        );
        let mut double = episode();
        double.episodes = vec![2, 3];
        assert_eq!(
            render("{show} S{season}E{episodes}", &double),
            ["Breaking Bad S01E02-03"]
        );
        assert_eq!(
            render(
                "{title} ({year}) {{tmdb-{tmdb}}}/{title}[ - {edition}][ - {imdb}] {resolution} {source}",
                &movie()
            ),
            ["Dune (2021) {tmdb-438631}", "Dune - Extended 2160p Blu-ray"]
        );
        assert_eq!(
            render("{show} [[{tvdb}]][ ({tmdb})]", &episode()),
            ["Breaking Bad [81189]"]
        );
    }

    #[test]
    fn unsafe_or_unknown_templates_are_refused() {
        for ok in [
            "{title}",
            "{show}/Season {season}/{show} S{season}E{episode}",
            "a/b/c/d/e",
            "{title}[ ({year})] {{tmdb-{tmdb}}}",
        ] {
            assert_eq!(check_template(ok, "show"), Ok(()), "{ok}");
        }
        for bad in [
            "/{title}",
            "../{title}",
            "{show}/./x",
            "{show}//x",
            "{show}/",
            "a\\b",
            "a/b/c/d/e/f",
            &"x".repeat(201),
            "{name}",
            "{title:2}",
            "{season:9}",
            "{title",
            "title}",
            "[{year}",
            "{year}]",
        ] {
            assert!(check_template(bad, "show").is_err(), "{bad}");
        }
    }

    #[test]
    fn names_are_safe() {
        assert_eq!(sanitize("a/b\\c:d*e?f\"g<h>i|j"), "abcdefghij");
        assert_eq!(sanitize("  ..hidden.. "), "hidden");
        assert_eq!(sanitize("///"), "Untitled");
        assert!(sanitize(&"é".repeat(200)).len() <= MAX_NAME_BYTES);
    }

    #[test]
    fn layouts_the_scanner_reads_are_told_apart() {
        let e = episode();
        for (template, ok) in [
            ("{show}/{season}/E{episode} {episode_title}", true),
            ("{show}/Season {season}/{episode} - {episode_title}", true),
            ("{show} - S{season}E{episode}", true),
            ("{show}/{episode_title}", false),
            ("{episode_title}", false),
        ] {
            let path = library_path(template, &e, "show");
            assert_eq!(recognized(&path, &e, "show"), ok, "{template} → {path}");
        }
        let m = movie();
        assert!(recognized(
            &library_path("{title} ({year})", &m, "movie"),
            &m,
            "movie"
        ));
        assert!(!recognized(
            &library_path("{quality}/{edition}", &m, "movie"),
            &m,
            "movie"
        ));
    }

    #[test]
    fn dotted_tokens_kinds_and_aliases() {
        // The new names, and the old ones reading as them.
        assert_eq!(
            render(
                "{movie.title} ({movie.year})/{movie.title} ({movie.year}) - {release.quality}",
                &movie()
            ),
            render("{title} ({year})/{title} ({year}) - {quality}", &movie())
        );
        assert_eq!(
            render(
                "{show.title}/{season.number}/E{episode.number} {episode.title}",
                &episode()
            ),
            render("{show}/{season}/E{episode} {episode_title}", &episode())
        );
        // Each kind its own tokens, release and ids for all.
        assert!(check_template("{movie.title} {ids.tmdb} {release.quality}", "movie").is_ok());
        assert!(
            check_template("{album.title}", "movie")
                .unwrap_err()
                .contains("is for tracks")
        );
        assert!(
            check_template("{episode.title}", "album")
                .unwrap_err()
                .contains("is for episodes")
        );
        assert!(
            check_template("{title} {year}", "show").is_ok(),
            "aliases read as the show's"
        );
        assert!(
            check_template("{movie.name}", "movie")
                .unwrap_err()
                .contains("unknown")
        );
        // Tracks: numbers with digits, an optional disc.
        let track = Naming {
            title: "Origin of Symmetry".into(),
            year: Some(2001),
            artist: Some("Muse".into()),
            track: Some(1),
            track_title: Some("New Born".into()),
            ..Naming::default()
        };
        assert_eq!(
            render(
                "{artist.name}/{album.title} ({album.year})/[{disc.number}-]{track.number:3} {track.title}",
                &track
            ),
            ["Muse", "Origin of Symmetry (2001)", "001 New Born"]
        );
        let second_disc = Naming {
            disc: Some(2),
            ..track.clone()
        };
        assert_eq!(
            render("[{disc.number}-]{track.number} {track.title}", &second_disc),
            ["2-01 New Born"]
        );
        // No folders in the template: Artist/Album (Year).
        assert_eq!(
            library_parts("{track.number} {track.title}", &track, "album"),
            ["Muse", "Origin of Symmetry (2001)", "01 New Born"]
        );
    }
}
