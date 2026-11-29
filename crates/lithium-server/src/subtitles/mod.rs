//! Subtitles outside the video: files next to it (read-only) and ones Lithium downloaded.

use std::path::{Path, PathBuf};

use anyhow::Result;
use sqlx::SqlitePool;

pub mod opensubtitles;

pub const EXTENSIONS: &[&str] = &["srt", "ass", "ssa", "vtt", "sub"];

/// ISO 639-2 (bibliographic), its terminology form when different, ISO 639-1, English name.
const LANGUAGES: &[(&str, &str, &str, &str)] = &[
    ("eng", "eng", "en", "english"),
    ("fre", "fra", "fr", "french"),
    ("ger", "deu", "de", "german"),
    ("spa", "spa", "es", "spanish"),
    ("ita", "ita", "it", "italian"),
    ("por", "por", "pt", "portuguese"),
    ("dut", "nld", "nl", "dutch"),
    ("jpn", "jpn", "ja", "japanese"),
    ("kor", "kor", "ko", "korean"),
    ("chi", "zho", "zh", "chinese"),
    ("rus", "rus", "ru", "russian"),
    ("swe", "swe", "sv", "swedish"),
    ("nor", "nor", "no", "norwegian"),
    ("dan", "dan", "da", "danish"),
    ("fin", "fin", "fi", "finnish"),
    ("pol", "pol", "pl", "polish"),
    ("cze", "ces", "cs", "czech"),
    ("gre", "ell", "el", "greek"),
    ("heb", "heb", "he", "hebrew"),
    ("hun", "hun", "hu", "hungarian"),
    ("tur", "tur", "tr", "turkish"),
    ("ara", "ara", "ar", "arabic"),
    ("hin", "hin", "hi", "hindi"),
    ("tha", "tha", "th", "thai"),
    ("vie", "vie", "vi", "vietnamese"),
    ("ind", "ind", "id", "indonesian"),
    ("rum", "ron", "ro", "romanian"),
    ("ukr", "ukr", "uk", "ukrainian"),
    ("bul", "bul", "bg", "bulgarian"),
    ("hrv", "hrv", "hr", "croatian"),
    ("srp", "srp", "sr", "serbian"),
    ("slo", "slk", "sk", "slovak"),
    ("slv", "slv", "sl", "slovenian"),
    ("est", "est", "et", "estonian"),
    ("lav", "lav", "lv", "latvian"),
    ("lit", "lit", "lt", "lithuanian"),
    ("per", "fas", "fa", "persian"),
    ("may", "msa", "ms", "malay"),
    ("cat", "cat", "ca", "catalan"),
    ("baq", "eus", "eu", "basque"),
    ("glg", "glg", "gl", "galician"),
    ("ice", "isl", "is", "icelandic"),
];

/// The ISO 639-2 (bibliographic) code for a 2- or 3-letter code or an English name.
pub fn language(token: &str) -> Option<&'static str> {
    let token = token.to_ascii_lowercase();
    let token = token.split(['-', '_']).next().unwrap_or_default();
    LANGUAGES
        .iter()
        .find(|(b, t, one, name)| [*b, *t, *one, *name].contains(&token))
        .map(|(b, ..)| *b)
}

/// The ISO 639-1 code(s) OpenSubtitles uses for an ISO 639-2 code.
pub fn provider_languages(code: &str) -> String {
    match language(code) {
        Some("por") => "pt-PT,pt-BR".into(),
        Some("chi") => "zh-CN,zh-TW".into(),
        Some(b) => LANGUAGES
            .iter()
            .find(|(x, ..)| *x == b)
            .map_or(code.to_owned(), |(_, _, one, _)| (*one).to_owned()),
        None => code.to_owned(),
    }
}

/// A subtitle file for a video.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct External {
    pub path: PathBuf,
    /// ISO 639-2 code, when the name tells.
    pub language: Option<String>,
    pub forced: bool,
    pub hearing_impaired: bool,
    /// Row id when Lithium downloaded it.
    pub downloaded: Option<i64>,
}

fn is_subtitle(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Language and flags from what follows the video's stem: `.fr.forced.srt`, ` - English SDH.srt`.
fn describe(rest: &str) -> (Option<String>, bool, bool) {
    let (mut language, mut forced, mut sdh) = (None, false, false);
    for token in rest
        .split(['.', '_', ' ', '-', '[', ']', '(', ')'])
        .filter(|t| !t.is_empty())
    {
        match token.to_ascii_lowercase().as_str() {
            "forced" | "foreign" => forced = true,
            "sdh" | "cc" => sdh = true,
            t if language.is_none() && t.len() >= 2 && !EXTENSIONS.contains(&t) => {
                language = self::language(t).map(str::to_owned)
            }
            _ => {}
        }
    }
    (language, forced, sdh)
}

/// Subtitle files next to `video` whose name starts with the video's name, sorted by name.
pub fn sidecars(video: &Path) -> Vec<External> {
    let (Some(dir), Some(stem)) = (video.parent(), video.file_stem()) else {
        return Vec::new();
    };
    let stem = stem.to_string_lossy().to_lowercase();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<External> = entries
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| is_subtitle(p))
        .filter_map(|path| {
            let name = path.file_name()?.to_string_lossy().to_lowercase();
            let rest = name.strip_prefix(&stem)?.to_owned();
            let (language, forced, hearing_impaired) = describe(&rest);
            Some(External {
                path,
                language,
                forced,
                hearing_impaired,
                downloaded: None,
            })
        })
        .collect();
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}

/// Every external subtitle of a media file: sidecars first, then downloaded ones, in a stable order.
pub async fn external(db: &SqlitePool, file_id: i64, video: &Path) -> Result<Vec<External>> {
    let video = video.to_path_buf();
    let mut all = tokio::task::spawn_blocking(move || sidecars(&video)).await?;
    let rows: Vec<(i64, String, String, bool, bool)> = sqlx::query_as(
        "SELECT id, path, language, forced, hearing_impaired FROM subtitles WHERE file_id = ? ORDER BY id",
    )
    .bind(file_id)
    .fetch_all(db)
    .await?;
    all.extend(
        rows.into_iter()
            .map(|(id, path, language, forced, hearing_impaired)| External {
                path: PathBuf::from(path),
                language: Some(language),
                forced,
                hearing_impaired,
                downloaded: Some(id),
            }),
    );
    Ok(all)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages() {
        assert_eq!(language("en"), Some("eng"));
        assert_eq!(language("FRA"), Some("fre"));
        assert_eq!(language("German"), Some("ger"));
        assert_eq!(language("pt-BR"), Some("por"));
        assert_eq!(language("xx"), None);
        assert_eq!(provider_languages("fre"), "fr");
        assert_eq!(provider_languages("por"), "pt-PT,pt-BR");
        assert_eq!(provider_languages("tlh"), "tlh");
    }

    #[test]
    fn sidecars_are_found_and_described() {
        let dir = tempfile::tempdir().unwrap();
        let video = dir.path().join("Movie (2010).mkv");
        for name in [
            "Movie (2010).mkv",
            "Movie (2010).srt",
            "Movie (2010).fr.forced.srt",
            "Movie (2010) - English SDH.srt",
            "Movie (2010).nfo",
            "Other.en.srt",
        ] {
            std::fs::write(dir.path().join(name), "").unwrap();
        }
        let found = sidecars(&video);
        let names: Vec<(String, Option<String>, bool, bool)> = found
            .iter()
            .map(|s| {
                (
                    s.path.file_name().unwrap().to_string_lossy().into_owned(),
                    s.language.clone(),
                    s.forced,
                    s.hearing_impaired,
                )
            })
            .collect();
        assert_eq!(
            names,
            [
                (
                    "Movie (2010) - English SDH.srt".into(),
                    Some("eng".into()),
                    false,
                    true
                ),
                (
                    "Movie (2010).fr.forced.srt".into(),
                    Some("fre".into()),
                    true,
                    false
                ),
                ("Movie (2010).srt".into(), None, false, false),
            ]
        );
    }
}
