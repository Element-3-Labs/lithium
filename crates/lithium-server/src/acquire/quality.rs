//! The quality ladder: resolution first, then source.

use super::release::ReleaseInfo;

/// Every quality, lowest first. The position is the rank.
pub const LADDER: [&str; 25] = [
    "unknown",
    "cam",
    "sdtv",
    "dvd",
    "webrip-480p",
    "webdl-480p",
    "bluray-480p",
    "hdtv-720p",
    "webrip-720p",
    "webdl-720p",
    "bluray-720p",
    "hdtv-1080p",
    "webrip-1080p",
    "webdl-1080p",
    "bluray-1080p",
    "remux-1080p",
    "webdl-2160p",
    "bluray-2160p",
    "remux-2160p",
    // Music: only compared with each other.
    "mp3",
    "aac",
    "mp3-v0",
    "mp3-320",
    "flac",
    "flac-24",
];

/// Music qualities on the ladder.
pub fn is_audio(id: &str) -> bool {
    matches!(
        id,
        "mp3" | "aac" | "mp3-v0" | "mp3-320" | "flac" | "flac-24"
    )
}

/// Rank of a quality id (0 for unknown ids).
pub fn rank(id: &str) -> usize {
    LADDER.iter().position(|q| *q == id).unwrap_or(0)
}

/// Human name: "Blu-ray 1080p", "WEB-DL 2160p", "Remux 2160p", "DVD".
pub fn label(id: &str) -> String {
    match id {
        "mp3" => return "MP3".into(),
        "aac" => return "AAC".into(),
        "mp3-v0" => return "MP3 V0".into(),
        "mp3-320" => return "MP3 320".into(),
        "flac" => return "FLAC".into(),
        "flac-24" => return "FLAC 24-bit".into(),
        _ => {}
    }
    let (source, resolution) = id.split_once('-').unwrap_or((id, ""));
    let source = match source {
        "bluray" => "Blu-ray",
        "webdl" => "WEB-DL",
        "webrip" => "WEBRip",
        "hdtv" => "HDTV",
        "remux" => "Remux",
        "dvd" => "DVD",
        "sdtv" => "SDTV",
        "cam" => "CAM",
        _ => "Unknown",
    };
    if resolution.is_empty() {
        source.to_owned()
    } else {
        format!("{source} {resolution}")
    }
}

/// The usual size of a quality, in MB per hour (low, high); none for unknown.
pub fn usual_mb_per_hour(id: &str) -> Option<(i64, i64)> {
    Some(match id {
        "mp3" | "aac" | "mp3-v0" | "mp3-320" => (40, 400),
        "flac" => (200, 3000),
        "flac-24" => (500, 8000),
        "unknown" => return None,
        q if q.ends_with("2160p") => (4000, 50_000),
        q if q.ends_with("1080p") => (1000, 20_000),
        q if q.ends_with("720p") => (400, 8000),
        _ => (150, 4000),
    })
}

/// The quality of a parsed release.
pub fn of(info: &ReleaseInfo) -> &'static str {
    // Music names an audio format and no picture ("WEB" is a common music source too).
    if info.resolution.is_none() && info.codec.is_none() {
        match (info.audio.as_deref(), info.bitrate.as_deref()) {
            (Some("flac"), Some("24bit")) => return "flac-24",
            (Some("flac"), _) => return "flac",
            (Some("mp3"), Some("320")) => return "mp3-320",
            (Some("mp3"), Some("v0")) => return "mp3-v0",
            (Some("mp3"), _) => return "mp3",
            (Some("aac" | "opus"), _) => return "aac",
            _ => {}
        }
    }
    let source = info.source.as_deref();
    let resolution = info.resolution.as_deref();
    match (source, resolution) {
        (Some("cam"), _) => "cam",
        (Some("remux"), Some("2160p")) => "remux-2160p",
        (Some("remux"), _) => "remux-1080p",
        (Some("dvd"), None | Some("480p" | "576p")) => "dvd",
        (Some("hdtv"), None | Some("480p" | "576p")) => "sdtv",
        (Some(source), Some(resolution)) => {
            let resolution = match resolution {
                "576p" => "480p",
                r => r,
            };
            // HDTV in 4K is rare: count it as a WEB-DL of that resolution.
            let source = match (source, resolution) {
                ("hdtv", "2160p") | ("webrip", "2160p") => "webdl",
                ("dvd", _) => "bluray",
                (s, _) => s,
            };
            LADDER
                .iter()
                .find(|q| **q == format!("{source}-{resolution}"))
                .copied()
                .unwrap_or("unknown")
        }
        // A known source without a resolution: assume its usual one.
        (Some("bluray" | "webdl"), None) => "webdl-720p",
        (Some("webrip"), None) => "webrip-720p",
        (None, Some("2160p")) => "webdl-2160p",
        (None, Some("1080p")) => "webdl-1080p",
        (None, Some("720p")) => "hdtv-720p",
        (None, Some(_)) => "sdtv",
        _ => "unknown",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acquire::release::parse;

    #[test]
    fn releases_map_onto_the_ladder() {
        for (title, quality) in [
            ("Movie.2020.1080p.WEB-DL.x264", "webdl-1080p"),
            ("Movie.2020.720p.BluRay.x264", "bluray-720p"),
            // A file Lithium renamed reads back the same.
            ("Movie (2020) - Blu-ray 1080p", "bluray-1080p"),
            ("Movie.2020.2160p.UHD.BluRay.REMUX.HEVC", "remux-2160p"),
            ("Movie.2020.BDRemux", "remux-1080p"),
            ("Show.S01E01.HDTV.x264", "sdtv"),
            ("Show.S01E01.720p.HDTV.x264", "hdtv-720p"),
            ("Movie.2020.DVDRip.XviD", "dvd"),
            ("Movie.2020.HDCAM", "cam"),
            ("Movie.2020.1080p", "webdl-1080p"),
            ("Movie.2020", "unknown"),
        ] {
            assert_eq!(of(&parse(title)), quality, "{title}");
        }
        assert!(rank("webdl-1080p") > rank("bluray-720p"));
        for (title, quality) in [
            ("Sia - 1000 Forms of Fear (2014) [FLAC 24bit]", "flac-24"),
            ("Sia-1000_Forms_Of_Fear-WEB-FLAC-2014-GRP", "flac"),
            ("Sia - 1000 Forms of Fear (2014) [MP3 320]", "mp3-320"),
            ("Sia - 1000 Forms of Fear 2014 MP3 V0", "mp3-v0"),
            ("Sia - 1000 Forms of Fear 2014 WEB AAC", "aac"),
            ("Movie.2020.1080p.WEB-DL.AAC.x264", "webdl-1080p"),
        ] {
            assert_eq!(of(&parse(title)), quality, "{title}");
        }
        assert!(rank("flac-24") > rank("flac") && rank("flac") > rank("mp3-320"));
        assert!(rank("mp3-320") > rank("mp3-v0") && rank("mp3-v0") > rank("mp3"));
        assert_eq!(label("flac-24"), "FLAC 24-bit");
        assert!(is_audio("aac") && !is_audio("webdl-1080p"));
        assert!(rank("remux-2160p") > rank("bluray-2160p"));
        assert_eq!(label("bluray-1080p"), "Blu-ray 1080p");
        assert_eq!(label("dvd"), "DVD");
    }
}
