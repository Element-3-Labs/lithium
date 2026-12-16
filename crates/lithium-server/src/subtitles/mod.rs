//! Subtitles outside the video: files next to it (read-only) and ones Lithium downloaded.

use std::path::{Path, PathBuf};

use anyhow::Result;
use sqlx::SqlitePool;

use crate::library::parse;

pub mod opensubtitles;
pub mod sync;
pub mod timing;
pub mod translate;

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

pub fn is_subtitle(path: &Path) -> bool {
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
pub fn sidecars(fs: &crate::share::Blocking, video: &Path) -> Vec<External> {
    let (Some(dir), Some(stem)) = (video.parent(), video.file_stem()) else {
        return Vec::new();
    };
    let stem = stem.to_string_lossy();
    let Ok(entries) = fs.list(dir) else {
        return Vec::new();
    };
    let names: Vec<String> = entries.iter().map(|(name, _)| name.clone()).collect();
    let mut found: Vec<External> = entries
        .into_iter()
        .map(|(name, _)| dir.join(name))
        .filter(|p| is_subtitle(p))
        .filter_map(|path| {
            let name = path.file_name()?.to_string_lossy().into_owned();
            if !parse::goes_with(&name, &stem, names.iter().map(String::as_str)) {
                return None;
            }
            let (language, forced, hearing_impaired) = describe(parse::after_stem(&name, &stem)?);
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
pub async fn external(
    db: &SqlitePool,
    fs: &crate::share::Blocking,
    file_id: i64,
    video: &Path,
) -> Result<Vec<External>> {
    let (video, fs) = (video.to_path_buf(), fs.clone());
    let mut all = tokio::task::spawn_blocking(move || sidecars(&fs, &video)).await?;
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

/// What OpenSubtitles needs to find subtitles for a media file: its hash, and the movie's or
/// episode's ids (else its title).
pub async fn query_for(
    db: &SqlitePool,
    fs: &crate::share::Blocking,
    file_id: i64,
    video: &Path,
) -> Result<opensubtitles::Query> {
    type Ids = sqlx::types::Json<std::collections::BTreeMap<String, String>>;
    #[derive(sqlx::FromRow)]
    struct Row {
        kind: String,
        title: String,
        year: Option<i64>,
        number: Option<i64>,
        ids: Ids,
        season: Option<i64>,
        show_title: Option<String>,
        show_ids: Option<Ids>,
    }
    let row: Option<Row> = sqlx::query_as(
        "SELECT i.kind, i.title, i.year, i.index_number AS number, i.external_ids AS ids, s.index_number AS season,
                sh.title AS show_title, sh.external_ids AS show_ids
         FROM media_files f JOIN items i ON i.id = f.item_id
         LEFT JOIN items s ON s.id = i.parent_id AND i.kind = 'episode'
         LEFT JOIN items sh ON sh.id = s.parent_id
         WHERE f.id = ?",
    )
        .bind(file_id)
        .fetch_optional(db)
        .await?;
    let (video, fs) = (video.to_path_buf(), fs.clone());
    let hash = tokio::task::spawn_blocking(move || opensubtitles::hash(&fs, &video))
        .await?
        .ok();
    let Some(Row {
        kind,
        title,
        year,
        number,
        ids,
        season,
        show_title,
        show_ids,
    }) = row
    else {
        return Ok(opensubtitles::Query {
            hash,
            ..Default::default()
        });
    };
    Ok(if kind == "episode" {
        let show = show_ids.map(|i| i.0).unwrap_or_default();
        opensubtitles::Query {
            hash,
            parent_imdb: show.get("imdb").cloned(),
            parent_tmdb: show.get("tmdb").cloned(),
            season,
            episode: number,
            title: show_title,
            ..Default::default()
        }
    } else {
        opensubtitles::Query {
            hash,
            imdb: ids.0.get("imdb").cloned(),
            tmdb: ids.0.get("tmdb").cloned(),
            title: Some(title),
            year,
            ..Default::default()
        }
    })
}

/// Downloads a found subtitle into `<data>/subtitles/<file id>/` and records it. Returns its id.
pub async fn save(
    db: &SqlitePool,
    data_dir: &Path,
    http: &crate::metadata::Http,
    creds: &opensubtitles::Credentials,
    file_id: i64,
    found: &opensubtitles::Found,
) -> Result<i64, SaveError> {
    let bytes = opensubtitles::download(http, creds, &found.provider_file_id).await?;
    let dir = data_dir.join("subtitles").join(file_id.to_string());
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(anyhow::Error::from)?;
    let language = language(&found.language).unwrap_or("und");
    let path = dir.join(format!("{}.{language}.srt", uuid::Uuid::new_v4().simple()));
    tokio::fs::write(&path, &bytes)
        .await
        .map_err(anyhow::Error::from)?;
    let id = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO subtitles (file_id, language, forced, hearing_impaired, provider, provider_file_id, release, path, added_at)
         VALUES (?, ?, ?, ?, 'opensubtitles', ?, ?, ?, {}) RETURNING id",
        crate::auth::NOW
    )))
    .bind(file_id)
    .bind(language)
    .bind(found.forced)
    .bind(found.hearing_impaired)
    .bind(&found.provider_file_id)
    .bind(&found.release)
    .bind(path.to_string_lossy())
    .fetch_one(db)
    .await
    .map_err(anyhow::Error::from)?;
    Ok(id)
}

#[derive(Debug, thiserror::Error)]
pub enum SaveError {
    #[error(transparent)]
    Provider(#[from] opensubtitles::Error),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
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

    #[tokio::test]
    async fn sidecars_are_found_and_described() {
        let dir = tempfile::tempdir().unwrap();
        let video = dir.path().join("Movie (2010).mkv");
        for name in [
            "Movie (2010).mkv",
            "Movie (2010).srt",
            "Movie (2010).fr.forced.srt",
            "Movie (2010) - English SDH.srt",
            "Movie (2010).nfo",
            "Other.en.srt",
            // Another film's, whose name starts the same.
            "Movie (2010) Part 2.mkv",
            "Movie (2010) Part 2.en.srt",
            "Movie (2010)b.en.srt",
        ] {
            std::fs::write(dir.path().join(name), "").unwrap();
        }
        let found = sidecars(&crate::share::Blocking::local_only().await, &video);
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
