//! Naming templates: how imported (and organized) files are named and laid out in a library.
//!
//! A template is a path: `/` separates folders, the last part is the file name (no extension).
//! - `{token}` is a value: title, show, year, season, episode, episodes, episode_title, quality,
//!   resolution, source, edition, tmdb, imdb, tvdb, tvmaze.
//! - `{season:1}` sets the digits of a number (season, episode, episodes; two by default).
//! - `[ … ]` is kept only when every token inside it has a value: `{title}[ ({year})]`.
//! - `{{`, `}}`, `[[` and `]]` are literal braces and brackets: `{{tmdb-{tmdb}}}`.

use std::collections::BTreeMap;
use std::path::Path;

use super::{quality, release};
use crate::library::parse;

/// File names are kept well under the usual 255-byte limit.
pub const MAX_NAME_BYTES: usize = 180;

const TOKENS: &[&str] = &[
    "title",
    "show",
    "year",
    "season",
    "episode",
    "episodes",
    "episode_title",
    "quality",
    "resolution",
    "source",
    "edition",
    "tmdb",
    "imdb",
    "tvdb",
    "tvmaze",
];
const NUMBERS: &[&str] = &["season", "episode", "episodes"];

/// What a template's tokens are filled with.
#[derive(Debug, Clone, Default)]
pub struct Naming {
    pub title: String,
    pub year: Option<i64>,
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
            "title" | "show" => self.title.clone(),
            "year" => self.year.map(|y| y.to_string()).unwrap_or_default(),
            "season" => self.season.map(number).unwrap_or_default(),
            "episode" => self
                .episodes
                .first()
                .copied()
                .map(number)
                .unwrap_or_default(),
            "episodes" => match (self.episodes.first(), self.episodes.last()) {
                (Some(&first), Some(&last)) if last != first => {
                    format!("{}-{}", number(first), number(last))
                }
                (Some(&first), _) => number(first),
                _ => String::new(),
            },
            "episode_title" => self.episode_title.clone().unwrap_or_default(),
            "quality" => self.quality.clone(),
            "resolution" => self.resolution.clone(),
            "source" => self.source.clone(),
            "edition" => self.edition.clone(),
            id => self.ids.get(id).cloned().unwrap_or_default(),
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

/// Reads one path part of a template.
fn pieces(part: &str) -> Result<Vec<Piece>, String> {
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
                if !TOKENS.contains(&name) {
                    return Err(format!("unknown {{{name}}}"));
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
/// `..` parts, and with known tokens.
pub fn check_template(template: &str) -> Result<(), String> {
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
        pieces(part)?;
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
            let filled = match pieces(part) {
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
        Some(e.season) == naming.season
            && naming.episodes.first() == Some(&e.episode)
            && parse::normalize(&e.show) == parse::normalize(&naming.title)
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
            ["Breaking Bad", "01", "E02 Cat's in the Bag"]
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
        assert_eq!(
            render(super::super::torrents::DEFAULT_MOVIE_TEMPLATE, &untitled),
            ["Alien Romulus"]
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
            assert_eq!(check_template(ok), Ok(()), "{ok}");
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
            assert!(check_template(bad).is_err(), "{bad}");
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
}
