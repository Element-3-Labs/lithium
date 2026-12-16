//! File-name and tag parsing. Pure functions over paths relative to a library folder.

use std::path::{Component, Path};
use std::sync::LazyLock;

use regex::Regex;

use super::LibraryKind;

pub const VIDEO_EXTENSIONS: &[&str] = &[
    "mkv", "mp4", "m4v", "avi", "mov", "webm", "ts", "m2ts", "wmv", "mpg", "mpeg",
];
pub const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "m4a", "aac", "ogg", "opus", "wav", "alac", "wma",
];
/// Video files named "sample" below this size are skipped.
const SAMPLE_MAX_BYTES: u64 = 300 * 1024 * 1024;

static YEAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(19\d{2}|20\d{2})\b").unwrap());
static RELEASE_TAG: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(2160p|1080p|1080i|720p|576p|480p|4k|uhd|bluray|blu-ray|bdrip|brrip|web-?dl|webrip|web|hdtv|dvdrip|dvd|remux|x264|x265|h\.?264|h\.?265|hevc|avc|xvid|hdr10?|dv|dts|truehd|atmos|aac|ac3|proper|repack|extended|unrated)\b",
    )
    .unwrap()
});
static EPISODE_SXE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)(?:^|[^a-z0-9])s(\d{1,2})[ ._-]*e(\d{1,3})").unwrap());
static EPISODE_NXN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|[^0-9])(\d{1,2})x(\d{2,3})(?:[^0-9]|$)").unwrap());
static SEASON_FOLDER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:season[ ._-]*\d+|s\d{1,2}|specials)$").unwrap());
/// "02 - Title", "E02", "Episode 2": an episode number leading a file name inside a season folder.
static EPISODE_LEADING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:e|ep|episode)?[ ._-]*(\d{1,3})(?:$|[ ._-])").unwrap());
static TRACK_FILE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d{1,3})[ ._-]*(?:-[ ._-]*)?(.+)$").unwrap());

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Movie {
    pub title: String,
    pub year: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Episode {
    pub show: String,
    pub season: i64,
    pub episode: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Tags {
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    pub album: Option<String>,
    pub title: Option<String>,
    pub track: Option<i64>,
    pub year: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Track {
    pub artist: String,
    pub album: String,
    pub album_year: Option<i64>,
    pub title: String,
    pub number: Option<i64>,
}

/// Whether a file belongs in a library of `kind` (extension and sample rules).
pub fn is_media(kind: LibraryKind, path: &Path, size: u64) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let ext = ext.to_ascii_lowercase();
    if kind == LibraryKind::Music {
        return AUDIO_EXTENSIONS.contains(&ext.as_str());
    }
    let is_sample = stem(path).to_lowercase().contains("sample") && size < SAMPLE_MAX_BYTES;
    VIDEO_EXTENSIONS.contains(&ext.as_str()) && !is_sample && !is_trailer(path)
}

/// A trailer file, as Plex, Jellyfin and Radarr name them: `trailer.mkv`, `Heat (1995)-trailer.mkv`
/// (or `.trailer`, `_trailer`), or any video in a `trailers` folder. It belongs to its title.
pub fn is_trailer(path: &Path) -> bool {
    let video = is_video(path);
    let stem = stem(path).to_lowercase();
    let in_trailers = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("trailers"));
    video
        && (in_trailers
            || stem == "trailer"
            || ["-trailer", ".trailer", "_trailer"]
                .iter()
                .any(|s| stem.ends_with(s)))
}

pub fn parse_movie(rel: &Path) -> Movie {
    let from_file = title_and_year(&clean(stem(rel)));
    if from_file.year.is_some() {
        return from_file;
    }
    match parent_names(rel).first() {
        Some(folder) => {
            let from_folder = title_and_year(&clean(folder));
            if from_folder.year.is_some() {
                from_folder
            } else {
                from_file
            }
        }
        None => from_file,
    }
}

/// Whether a folder name is a season folder ("Season 2", "S02", "Specials").
pub fn is_season_folder(name: &str) -> bool {
    SEASON_FOLDER.is_match(name)
}

/// `None` when the file has no episode marker or no show name can be found.
pub fn parse_episode(rel: &Path) -> Option<Episode> {
    let name = clean(stem(rel));
    let folders = parent_names(rel);
    // "Season 1", "S01", "Specials", or just "01" inside a show folder.
    let season_folder = folders.first().filter(|f| {
        SEASON_FOLDER.is_match(f)
            || (folders.len() > 1
                && (1..=2).contains(&f.len())
                && f.bytes().all(|b| b.is_ascii_digit()))
    });
    let specials = season_folder.is_some_and(|f| f.eq_ignore_ascii_case("specials"));
    let (start, season, episode) = match EPISODE_SXE
        .captures(&name)
        .or_else(|| EPISODE_NXN.captures(&name))
    {
        Some(caps) => (
            caps.get(0)?.start(),
            caps[1].parse().ok()?,
            caps[2].parse().ok()?,
        ),
        // Only a number inside a season folder: "Show/Season 01/02 - Title.mkv".
        None => {
            let folder = season_folder?;
            let caps = EPISODE_LEADING.captures(&name)?;
            let season = if specials {
                0
            } else {
                folder
                    .trim_start_matches(|c: char| !c.is_ascii_digit())
                    .parse()
                    .ok()?
            };
            (0, season, caps[1].parse().ok()?)
        }
    };
    let season = if specials { 0 } else { season };

    let from_name = trim_title(&name[..start]);
    let show = if !from_name.is_empty() {
        from_name
    } else {
        let folder = if season_folder.is_some() {
            folders.get(1)
        } else {
            folders.first()
        };
        trim_title(&clean(folder?))
    };
    (!show.is_empty()).then_some(Episode {
        show,
        season,
        episode,
    })
}

pub fn parse_track(rel: &Path, tags: Tags) -> Track {
    let folders = parent_names(rel);
    let folder_album = folders.first().map(|f| title_and_year(f));
    let (file_number, file_title) = match TRACK_FILE.captures(stem(rel)) {
        Some(c) => (c[1].parse().ok(), trim_title(&c[2])),
        None => (None, trim_title(stem(rel))),
    };
    let non_empty = |s: Option<String>| s.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());

    Track {
        artist: non_empty(tags.album_artist)
            .or_else(|| non_empty(tags.artist))
            .or_else(|| folders.get(1).cloned())
            .unwrap_or_else(|| "Unknown Artist".into()),
        album: non_empty(tags.album)
            .or_else(|| folder_album.as_ref().map(|a| a.title.clone()))
            .unwrap_or_else(|| "Unknown Album".into()),
        album_year: tags.year.or_else(|| folder_album.and_then(|a| a.year)),
        title: non_empty(tags.title).unwrap_or(file_title),
        number: tags.track.or(file_number),
    }
}

pub fn parse_video(rel: &Path) -> String {
    trim_title(&clean(stem(rel)))
}

/// Sort key: lowercase without a leading article.
pub fn sort_title(title: &str) -> String {
    let lower = title.trim().to_lowercase();
    for article in ["the ", "a ", "an "] {
        if let Some(rest) = lower.strip_prefix(article) {
            return rest.trim_start().to_owned();
        }
    }
    lower
}

/// Identity key: lowercase alphanumerics separated by single spaces.
pub fn normalize(title: &str) -> String {
    title
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

// ---- helpers ----

pub fn stem(path: &Path) -> &str {
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
}

pub fn is_video(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| VIDEO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// What follows a video's name (`stem`) in the name of a file next to it: `.en.srt` for
/// "Heat.en.srt". None when it's named after something else ("Heatwave.srt").
pub fn after_stem<'a>(name: &'a str, stem: &str) -> Option<&'a str> {
    let (head, rest) = name.split_at_checked(stem.len())?;
    (head.to_lowercase() == stem.to_lowercase() && !rest.starts_with(char::is_alphanumeric))
        .then_some(rest)
}

/// Whether `name`, in a folder with the files `names`, goes with the video named `stem` rather than
/// with another whose name starts the same: "Alien.Resurrection.srt" isn't Alien's.
pub fn goes_with<'a>(name: &str, stem: &str, names: impl IntoIterator<Item = &'a str>) -> bool {
    after_stem(name, stem).is_some()
        && !names.into_iter().map(Path::new).any(|other| {
            is_video(other)
                && !is_trailer(other)
                && self::stem(other).len() > stem.len()
                && after_stem(name, self::stem(other)).is_some()
        })
}

/// Folder names above the file, nearest first.
fn parent_names(rel: &Path) -> Vec<String> {
    let mut names: Vec<String> = rel
        .parent()
        .into_iter()
        .flat_map(Path::components)
        .filter_map(|c| match c {
            Component::Normal(name) => name.to_str().map(str::to_owned),
            _ => None,
        })
        .collect();
    names.reverse();
    names
}

/// Scene-style names use dots/underscores as spaces; names with spaces keep their dots.
fn clean(name: &str) -> String {
    let spaced = if name.contains(' ') {
        name.replace('_', " ")
    } else {
        name.replace(['.', '_'], " ")
    };
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn title_and_year(cleaned: &str) -> Movie {
    let year = YEAR.find_iter(cleaned).filter(|m| m.start() > 0).last();
    match year {
        Some(m) if !trim_title(&cleaned[..m.start()]).is_empty() => Movie {
            title: trim_title(&cleaned[..m.start()]),
            year: m.as_str().parse().ok(),
        },
        _ => {
            let end = RELEASE_TAG
                .find(cleaned)
                .map_or(cleaned.len(), |m| m.start());
            let title = trim_title(&cleaned[..end]);
            Movie {
                title: if title.is_empty() {
                    trim_title(cleaned)
                } else {
                    title
                },
                year: None,
            }
        }
    }
}

fn trim_title(s: &str) -> String {
    s.trim_matches(|c: char| c.is_whitespace() || "-–([{._".contains(c))
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    fn movie(title: &str, year: Option<i64>) -> Movie {
        Movie {
            title: title.into(),
            year,
        }
    }

    #[test]
    fn recognizes_media_by_library_kind() {
        let gb = 1024 * 1024 * 1024;
        assert!(is_media(LibraryKind::Movies, &p("a/Movie.MKV"), gb));
        assert!(!is_media(LibraryKind::Movies, &p("a/movie.nfo"), 10));
        assert!(!is_media(LibraryKind::Movies, &p("a/cover.jpg"), 10));
        assert!(!is_media(LibraryKind::Movies, &p("a/song.flac"), 10));
        assert!(is_media(LibraryKind::Music, &p("a/song.FLAC"), 10));
        assert!(!is_media(LibraryKind::Music, &p("a/clip.mkv"), 10));
        assert!(!is_media(
            LibraryKind::Movies,
            &p("a/movie-sample.mkv"),
            50 * 1024 * 1024
        ));
        assert!(is_media(LibraryKind::Movies, &p("Sampled (2020).mkv"), gb));
        for trailer in [
            "Heat (1995)/Heat (1995)-trailer.mkv",
            "Heat (1995)/trailer.mp4",
            "Heat (1995)/Trailers/Teaser.mkv",
            "Show/Show.Trailer.mkv",
        ] {
            assert!(is_trailer(&p(trailer)), "{trailer}");
            assert!(!is_media(LibraryKind::Movies, &p(trailer), gb), "{trailer}");
        }
        assert!(!is_trailer(&p("Trailer Park Boys (2001)/S01E01.mkv")));
        assert!(!is_trailer(&p("Heat (1995)/Heat (1995)-trailer.nfo")));
        assert!(!is_media(LibraryKind::Shows, &p("noext"), gb));
    }

    #[test]
    fn files_go_with_the_video_they_are_named_after() {
        let folder = [
            "Alien.mkv",
            "Alien-trailer.mp4",
            "Alien.Resurrection.mkv",
            "Alien.Resurrection.en.srt",
        ];
        let goes = |name, stem| goes_with(name, stem, folder);
        assert_eq!(after_stem("Alien.en.srt", "alien"), Some(".en.srt"));
        assert!(goes("Alien.en.srt", "Alien"));
        assert!(goes("Alien - English.srt", "Alien"));
        assert!(goes("Alien-trailer.mp4", "Alien"));
        assert!(goes("Alien-trailer.srt", "Alien"));
        assert!(!goes("Aliens.en.srt", "Alien"));
        assert!(!goes("Alien.Resurrection.en.srt", "Alien"));
        assert!(goes("Alien.Resurrection.en.srt", "Alien.Resurrection"));
        assert!(!goes("Ali.srt", "Alien"));
        assert_eq!(after_stem("é.srt", "ab"), None);
    }

    #[test]
    fn movie_names() {
        let cases = [
            (
                "The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv",
                movie("The Matrix", Some(1999)),
            ),
            ("Inception (2010)/movie.mkv", movie("Inception", Some(2010))),
            ("Up (2009)/Up (2009) 2160p.mkv", movie("Up", Some(2009))),
            (
                "Blade Runner 2049 (2017).mkv",
                movie("Blade Runner 2049", Some(2017)),
            ),
            (
                "2001 A Space Odyssey (1968).mkv",
                movie("2001 A Space Odyssey", Some(1968)),
            ),
            ("1917.2019.2160p.WEB-DL.mkv", movie("1917", Some(2019))),
            ("Mr. Nobody (2009).mkv", movie("Mr. Nobody", Some(2009))),
            ("Amelie.1080p.BluRay.mkv", movie("Amelie", None)),
            ("Some Folder/Home Movie.mp4", movie("Home Movie", None)),
            ("Heat_1995_[1080p].mkv", movie("Heat", Some(1995))),
        ];
        for (path, expected) in cases {
            assert_eq!(parse_movie(&p(path)), expected, "{path}");
        }
    }

    #[test]
    fn episode_names() {
        let ep = |show: &str, season, episode| {
            Some(Episode {
                show: show.into(),
                season,
                episode,
            })
        };
        let cases = [
            (
                "Breaking Bad/Season 1/Breaking Bad - S01E03 - ...And the Bag's in the River.mkv",
                ep("Breaking Bad", 1, 3),
            ),
            (
                "The Office (US)/Season 2/S02E01.mkv",
                ep("The Office (US)", 2, 1),
            ),
            ("Show.Name.s1e2.720p.HDTV.mkv", ep("Show Name", 1, 2)),
            ("Fargo/Fargo 2x05.mkv", ep("Fargo", 2, 5)),
            ("Lost/Season 1/Lost.S01E01E02.Pilot.mkv", ep("Lost", 1, 1)),
            (
                "Doctor Who/Specials/Doctor.Who.S00E05.mkv",
                ep("Doctor Who", 0, 5),
            ),
            (
                "Doctor Who/Specials/Doctor.Who.S04E00.mkv",
                ep("Doctor Who", 0, 0),
            ),
            ("Firefly/S01/S01E04.mkv", ep("Firefly", 1, 4)),
            ("Loose/S01E04.mkv", ep("Loose", 1, 4)),
            ("No Marker/Season 1/Pilot.mkv", None),
            (
                "Breaking Bad/season 01/02 - Cat's in the Bag.mkv",
                ep("Breaking Bad", 1, 2),
            ),
            ("Firefly/S01/E04.mkv", ep("Firefly", 1, 4)),
            ("Firefly/Season 1/Episode 5.mkv", ep("Firefly", 1, 5)),
            ("Doctor Who/Specials/03.mkv", ep("Doctor Who", 0, 3)),
            ("Loose/02 - Title.mkv", None),
            ("Show/Season 1/1917.mkv", None),
            (
                "Breaking Bad/01/E02 Cat's in the Bag.mkv",
                ep("Breaking Bad", 1, 2),
            ),
            (
                "Breaking Bad/1/Breaking Bad S01E03.mkv",
                ep("Breaking Bad", 1, 3),
            ),
            // A show named with a number is still its own folder.
            ("24/S02E01.mkv", ep("24", 2, 1)),
            ("S01E04.mkv", None),
        ];
        for (path, expected) in cases {
            assert_eq!(parse_episode(&p(path)), expected, "{path}");
        }
    }

    #[test]
    fn tracks_from_tags_or_folders() {
        let tagged = Tags {
            artist: Some("Daft Punk feat. Romanthony".into()),
            album_artist: Some("Daft Punk".into()),
            album: Some("Discovery".into()),
            title: Some("One More Time".into()),
            track: Some(1),
            year: Some(2001),
        };
        let track = parse_track(&p("x/y/01 track.flac"), tagged);
        assert_eq!(
            track,
            Track {
                artist: "Daft Punk".into(),
                album: "Discovery".into(),
                album_year: Some(2001),
                title: "One More Time".into(),
                number: Some(1),
            }
        );

        let untagged = parse_track(
            &p("Air/Moon Safari (1998)/02 - Sexy Boy.mp3"),
            Tags::default(),
        );
        assert_eq!(untagged.artist, "Air");
        assert_eq!(untagged.album, "Moon Safari");
        assert_eq!(untagged.album_year, Some(1998));
        assert_eq!(untagged.title, "Sexy Boy");
        assert_eq!(untagged.number, Some(2));

        let loose = parse_track(&p("song.mp3"), Tags::default());
        assert_eq!(
            (loose.artist.as_str(), loose.album.as_str()),
            ("Unknown Artist", "Unknown Album")
        );
        assert_eq!(loose.title, "song");

        let blank_tags = Tags {
            artist: Some("  ".into()),
            ..Tags::default()
        };
        assert_eq!(parse_track(&p("A/B/03.Song.mp3"), blank_tags).artist, "A");
    }

    #[test]
    fn video_titles() {
        assert_eq!(
            parse_video(&p("Holidays/2019_beach_day.mp4")),
            "2019 beach day"
        );
        assert_eq!(
            parse_video(&p("Talk - Rust in 2026.mkv")),
            "Talk - Rust in 2026"
        );
    }

    #[test]
    fn sort_and_identity_keys() {
        assert_eq!(sort_title("The Matrix"), "matrix");
        assert_eq!(sort_title("A Quiet Place"), "quiet place");
        assert_eq!(sort_title("An Education"), "education");
        assert_eq!(sort_title("Theory"), "theory");
        assert_eq!(normalize("The Office (US)"), "the office us");
        assert_eq!(normalize("Amélie: Part 2!"), "amélie part 2");
    }
}
