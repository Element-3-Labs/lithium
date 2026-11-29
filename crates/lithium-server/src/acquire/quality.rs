//! The quality ladder: resolution first, then source.

use super::release::ReleaseInfo;

/// Every quality, lowest first. The position is the rank.
pub const LADDER: [&str; 19] = [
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
];

/// Rank of a quality id (0 for unknown ids).
pub fn rank(id: &str) -> usize {
    LADDER.iter().position(|q| *q == id).unwrap_or(0)
}

/// Human name: "Blu-ray 1080p", "WEB-DL 2160p", "Remux 2160p", "DVD".
pub fn label(id: &str) -> String {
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

/// The quality of a parsed release.
pub fn of(info: &ReleaseInfo) -> &'static str {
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
        assert!(rank("remux-2160p") > rank("bluray-2160p"));
        assert_eq!(label("bluray-1080p"), "Blu-ray 1080p");
        assert_eq!(label("dvd"), "DVD");
    }
}
