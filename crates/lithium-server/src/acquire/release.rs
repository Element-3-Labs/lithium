//! Release names ("The.Matrix.1999.2160p.UHD.BluRay.REMUX.HDR.HEVC.TrueHD.7.1.Atmos-GROUP")
//! parsed into what a quality decision needs.

use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Debug, Clone, Default, PartialEq, Serialize, ToSchema)]
pub struct ReleaseInfo {
    pub title: String,
    pub year: Option<i64>,
    pub season: Option<i64>,
    /// Episode numbers; empty with a season means a full-season pack.
    pub episodes: Vec<i64>,
    /// `2160p`, `1080p`, `720p`, `576p` or `480p`.
    pub resolution: Option<String>,
    /// `remux`, `bluray`, `webdl`, `webrip`, `hdtv`, `dvd` or `cam` (cam and telesync).
    pub source: Option<String>,
    /// `h264`, `hevc`, `av1`, `vc1`, `mpeg2` or `xvid`.
    pub codec: Option<String>,
    /// `dv`, `hdr10plus`, `hdr10`, `hlg`.
    pub hdr: Vec<String>,
    /// `truehd`, `dtshd`, `dts`, `eac3`, `ac3`, `aac`, `flac`, `opus`, `mp3`.
    pub audio: Option<String>,
    pub atmos: bool,
    /// Music: `24bit` (hi-res lossless), `320` or `v0` (MP3 bitrates).
    pub bitrate: Option<String>,
    /// `7.1`, `5.1`, `2.0`.
    pub channels: Option<String>,
    /// ISO 639-2 audio languages named in the title; `mul` for MULTi.
    pub languages: Vec<String>,
    /// ISO 639-2 subtitle languages named in the title (VOSTFR: French), with the original audio.
    pub subtitles: Vec<String>,
    pub group: Option<String>,
    pub proper: bool,
    pub repack: bool,
    /// "Extended", "Director's Cut", "Unrated", "Remastered", "IMAX", "Theatrical", "Uncut".
    pub edition: Option<String>,
}

static SEASON_EPISODES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\bS(\d{1,2})((?:[ .\-]?E\d{1,3})+)(?:-E?(\d{1,3}))?\b").unwrap()
});
static EPISODE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)([ .\-]?)E(\d{1,3})").unwrap());
static NXN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\b(\d{1,2})x(\d{2,3})\b").unwrap());
static SEASON_PACK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(?:S(\d{1,2})|Season[ .]?(\d{1,2}))\b").unwrap());
static YEAR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(19[0-9]{2}|20[0-9]{2})\b").unwrap());
static RESOLUTION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(2160p|4k|uhd|1080[pi]|720p|576p|480p)\b").unwrap());
static GROUP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"-([A-Za-z0-9]+)(?:\[[^\]]*\])?$").unwrap());
static EDITION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(extended(?:[ .](?:cut|edition))?|director'?s[ .]cut|unrated|remastered|imax|theatrical(?:[ .]cut)?|uncut)\b").unwrap()
});
static HI_RES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b24[ \-]?bit\b|\b24[ \-/]?(?:44|48|88|96|176|192)\b|\bhi[ \-]?res\b").unwrap()
});
static CHANNELS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b([1-7])[ .]([01])\b").unwrap());

/// Lowercase words of a release name, separators removed.
fn words(name: &str) -> Vec<String> {
    name.split(|c: char| {
        matches!(
            c,
            '.' | ' ' | '_' | '[' | ']' | '(' | ')' | '{' | '}' | '+' | ','
        )
    })
    .filter(|w| !w.is_empty())
    .flat_map(|w| {
        // Keep "WEB-DL", "Blu-ray" (as Lithium names files) and "DTS-HD" whole; split the group off "x264-GROUP".
        if w.contains('-')
            && !["web-dl", "blu-ray", "dts-hd", "dts-x", "hdr10-plus"]
                .contains(&w.to_lowercase().as_str())
        {
            w.split('-').map(str::to_lowercase).collect::<Vec<_>>()
        } else {
            vec![w.to_lowercase()]
        }
    })
    .collect()
}

fn language(word: &str) -> Option<&'static str> {
    Some(match word {
        "multi" | "multi2" | "multi3" => "mul",
        "french" | "truefrench" | "vff" | "vfq" | "vf2" | "vfi" | "vf" => "fre",
        "german" => "ger",
        "italian" | "ita" => "ita",
        "spanish" | "castellano" | "esp" | "latino" => "spa",
        "japanese" => "jpn",
        "korean" => "kor",
        "russian" => "rus",
        "dutch" => "dut",
        "portuguese" => "por",
        "english" => "eng",
        _ => return None,
    })
}

/// Subtitled releases: the original audio, with subtitles in this language.
fn subtitle_language(word: &str) -> Option<&'static str> {
    Some(match word {
        "vostfr" | "vost" | "vostf" | "subfrench" | "subfr" | "stfr" => "fre",
        "subita" => "ita",
        "subspa" | "vose" => "spa",
        "subger" => "ger",
        _ => return None,
    })
}

/// Short language tags, only read after the title (where "Spa" can't be a word of it).
fn short_language(word: &str) -> Option<&'static str> {
    Some(match word {
        "fr" | "fre" => "fre",
        "ger" | "deu" => "ger",
        "eng" | "en" => "eng",
        "jap" | "jpn" => "jpn",
        "spa" => "spa",
        _ => return None,
    })
}

impl ReleaseInfo {
    /// A music release: an audio bitrate (`24bit`, `320`), or a music format with no video in the name.
    pub fn is_music(&self) -> bool {
        self.bitrate.is_some()
            || (self.resolution.is_none()
                && self.codec.is_none()
                && matches!(self.audio.as_deref(), Some("flac" | "mp3" | "opus")))
    }
}

/// Parses a release title.
pub fn parse(name: &str) -> ReleaseInfo {
    let name = name.trim();
    let name = name
        .strip_suffix(".torrent")
        .or_else(|| name.strip_suffix(".nzb"))
        .or_else(|| name.strip_suffix(".mkv"))
        .or_else(|| name.strip_suffix(".flac"))
        .or_else(|| name.strip_suffix(".mp3"))
        .unwrap_or(name);
    let words = words(name);
    let has = |w: &str| words.iter().any(|x| x == w);
    let mut info = ReleaseInfo::default();

    // Episodes and seasons.
    let mut boundary = name.len();
    if let Some(caps) = SEASON_EPISODES.captures(name) {
        info.season = caps[1].parse().ok();
        // "E05E06" lists episodes; "E05-E07" is a range.
        for ep in EPISODE.captures_iter(&caps[2]) {
            let Ok(n) = ep[2].parse::<i64>() else {
                continue;
            };
            match info.episodes.last() {
                Some(&prev) if &ep[1] == "-" && n > prev => info.episodes.extend(prev + 1..=n),
                _ => info.episodes.push(n),
            }
        }
        if let (Some(end), Some(&first)) = (
            caps.get(3).and_then(|m| m.as_str().parse::<i64>().ok()),
            info.episodes.last(),
        ) {
            info.episodes.extend(first + 1..=end);
        }
        boundary = boundary.min(caps.get(0).unwrap().start());
    } else if let Some(caps) = NXN.captures(name) {
        info.season = caps[1].parse().ok();
        info.episodes = vec![caps[2].parse().unwrap_or(0)];
        boundary = boundary.min(caps.get(0).unwrap().start());
    } else if let Some(caps) = SEASON_PACK.captures(name) {
        info.season = caps
            .get(1)
            .or(caps.get(2))
            .and_then(|m| m.as_str().parse().ok());
        boundary = boundary.min(caps.get(0).unwrap().start());
    }

    // Resolution.
    if let Some(m) = RESOLUTION.find(name) {
        info.resolution = Some(
            match m.as_str().to_lowercase().as_str() {
                "2160p" | "4k" | "uhd" => "2160p",
                "1080p" | "1080i" => "1080p",
                other => return_static(other),
            }
            .to_owned(),
        );
        boundary = boundary.min(m.start());
    }

    if let Some(m) = EDITION.find(name) {
        let lower = m.as_str().to_lowercase();
        info.edition = Some(
            if lower.starts_with("extended") {
                "Extended"
            } else if lower.starts_with("director") {
                "Director's Cut"
            } else if lower == "unrated" {
                "Unrated"
            } else if lower == "remastered" {
                "Remastered"
            } else if lower == "imax" {
                "IMAX"
            } else if lower.starts_with("theatrical") {
                "Theatrical"
            } else {
                "Uncut"
            }
            .into(),
        );
        boundary = boundary.min(m.start());
    }

    // Source, most specific first.
    info.source = if has("remux") || has("bdremux") || has("uhdremux") {
        Some("remux")
    } else if has("bluray")
        || has("blu-ray")
        || has("bdrip")
        || has("brrip")
        || has("bdremux")
        || has("bd")
    {
        Some("bluray")
    } else if has("web-dl") || has("webdl") || (has("web") && !has("webrip")) {
        Some("webdl")
    } else if has("webrip") {
        Some("webrip")
    } else if has("hdtv") || has("pdtv") || has("dsr") {
        Some("hdtv")
    } else if has("dvdrip") || has("dvd") || has("dvd9") || has("dvd5") {
        Some("dvd")
    } else if has("cam") || has("hdcam") || has("ts") || has("telesync") || has("hdts") || has("tc")
    {
        Some("cam")
    } else {
        None
    }
    .map(str::to_owned);

    info.codec = if has("x265") || has("h265") || has("hevc") {
        Some("hevc")
    } else if has("x264") || has("h264") || has("avc") {
        Some("h264")
    } else if has("av1") {
        Some("av1")
    } else if has("vc-1") || has("vc1") {
        Some("vc1")
    } else if has("mpeg2") {
        Some("mpeg2")
    } else if has("xvid") || has("divx") {
        Some("xvid")
    } else {
        None
    }
    .map(str::to_owned);

    if has("dv")
        || has("dovi")
        || has("dolbyvision")
        || name.to_lowercase().contains("dolby.vision")
        || name.to_lowercase().contains("dolby vision")
    {
        info.hdr.push("dv".into());
    }
    if has("hdr10plus") || has("hdr10-plus") || name.contains("HDR10+") {
        info.hdr.push("hdr10plus".into());
    } else if has("hdr") || has("hdr10") {
        info.hdr.push("hdr10".into());
    }
    if has("hlg") {
        info.hdr.push("hlg".into());
    }

    let lower = name.to_lowercase();
    info.audio = if has("truehd") {
        Some("truehd")
    } else if has("dts-hd")
        || lower.contains("dts-hd")
        || has("dtshd")
        || has("dts-x")
        || has("dtsx")
    {
        Some("dtshd")
    } else if has("dts") {
        Some("dts")
    } else if has("ddp")
        || has("eac3")
        || has("dd+")
        || lower.contains("ddp5")
        || lower.contains("dd+")
    {
        Some("eac3")
    } else if has("ac3") || has("dd") || lower.contains("dd5.1") || has("dd5") {
        Some("ac3")
    } else if has("aac") || lower.contains("aac2") || lower.contains("aac5") {
        Some("aac")
    } else if has("flac") {
        Some("flac")
    } else if has("opus") {
        Some("opus")
    } else if has("mp3") {
        Some("mp3")
    } else {
        None
    }
    .map(str::to_owned);
    info.atmos = has("atmos");
    info.bitrate = if HI_RES.is_match(name) {
        Some("24bit")
    } else if has("320") || has("320kbps") || lower.contains("320kbps") {
        Some("320")
    } else if has("v0") || lower.contains("v0 vbr") {
        Some("v0")
    } else {
        None
    }
    .map(str::to_owned);
    info.channels = CHANNELS
        .captures(name)
        .map(|c| format!("{}.{}", &c[1], &c[2]));

    for word in &words {
        if let Some(language) = language(word)
            && !info.languages.iter().any(|l| l == language)
        {
            info.languages.push(language.to_owned());
        }
        if let Some(language) = subtitle_language(word)
            && !info.subtitles.iter().any(|l| l == language)
        {
            info.subtitles.push(language.to_owned());
        }
    }
    info.proper = has("proper");
    info.repack = has("repack") || has("rerip");
    info.group = GROUP.captures(name).map(|c| c[1].to_owned()).filter(|g| {
        let g = g.to_lowercase();
        !["dl", "hd", "x264", "x265", "rip"].contains(&g.as_str()) && g.parse::<i64>().is_err()
    });

    // Year: the last one before the first marker (titles can start with a number: "2012").
    let before = &name[..boundary];
    let year = YEAR.find_iter(before).filter(|m| m.start() > 0).last();
    if let Some(year) = year {
        info.year = year.as_str().parse().ok();
        boundary = year.start();
    } else if boundary == name.len() {
        // No marker at all: stop at the first technical word.
        boundary = first_technical_word(name).unwrap_or(name.len());
    }
    info.title = clean_title(&name[..boundary]);
    for word in self::words(&name[boundary..]) {
        if let Some(language) = short_language(&word)
            && !info.languages.iter().any(|l| l == language)
        {
            info.languages.push(language.to_owned());
        }
    }
    info
}

fn return_static(value: &str) -> &'static str {
    match value {
        "720p" => "720p",
        "576p" => "576p",
        _ => "480p",
    }
}

fn first_technical_word(name: &str) -> Option<usize> {
    static TECH: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)[ .\-_\[(](?:web|webrip|web-dl|bluray|hdtv|dvdrip|x264|x265|hevc|remux|multi|french|proper|repack|flac|mp3|aac|320|v0|24bit)\b").unwrap()
    });
    TECH.find(name).map(|m| m.start())
}

fn clean_title(raw: &str) -> String {
    let spaced: String = raw
        .chars()
        .map(|c| if matches!(c, '.' | '_') { ' ' } else { c })
        .collect();
    spaced
        .trim_matches(|c: char| c.is_whitespace() || matches!(c, '-' | '(' | '[' | ')' | ']'))
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(name: &str) -> ReleaseInfo {
        parse(name)
    }

    #[test]
    fn editions() {
        for (name, edition, title) in [
            (
                "Aliens.1986.Extended.Edition.1080p.BluRay",
                Some("Extended"),
                "Aliens",
            ),
            (
                "Blade.Runner.1982.Directors.Cut.2160p",
                Some("Director's Cut"),
                "Blade Runner",
            ),
            (
                "Amadeus Director's Cut 1984 1080p",
                Some("Director's Cut"),
                "Amadeus",
            ),
            ("Dune.2021.IMAX.2160p.WEB-DL", Some("IMAX"), "Dune"),
            ("Some.Movie.Unrated.720p", Some("Unrated"), "Some Movie"),
            ("The.Matrix.1999.1080p", None, "The Matrix"),
        ] {
            let r = p(name);
            assert_eq!(r.edition.as_deref(), edition, "{name}");
            assert_eq!(r.title, title, "{name}");
        }
    }

    #[test]
    fn movies() {
        let r = p("The.Matrix.1999.2160p.UHD.BluRay.REMUX.HDR.DV.HEVC.TrueHD.7.1.Atmos-GROUP");
        assert_eq!((r.title.as_str(), r.year), ("The Matrix", Some(1999)));
        assert_eq!(r.resolution.as_deref(), Some("2160p"));
        assert_eq!(r.source.as_deref(), Some("remux"));
        assert_eq!(r.codec.as_deref(), Some("hevc"));
        assert_eq!(r.hdr, ["dv", "hdr10"]);
        assert_eq!(
            (r.audio.as_deref(), r.atmos, r.channels.as_deref()),
            (Some("truehd"), true, Some("7.1"))
        );
        assert_eq!(r.group.as_deref(), Some("GROUP"));
        assert_eq!(r.season, None);

        let r = p("2012.2009.1080p.BluRay.x264.DTS-HD.MA.5.1-FGT");
        assert_eq!((r.title.as_str(), r.year), ("2012", Some(2009)));
        assert_eq!(
            (r.source.as_deref(), r.codec.as_deref(), r.audio.as_deref()),
            (Some("bluray"), Some("h264"), Some("dtshd"))
        );
        assert_eq!(r.group.as_deref(), Some("FGT"));

        let r = p("Les Lascars (2009) MULTi VFF 1080p WEB-DL H265 DDP5.1-BULiTT");
        assert_eq!((r.title.as_str(), r.year), ("Les Lascars", Some(2009)));
        assert_eq!(r.languages, ["mul", "fre"]);
        assert_eq!(
            (r.source.as_deref(), r.codec.as_deref(), r.audio.as_deref()),
            (Some("webdl"), Some("hevc"), Some("eac3"))
        );

        let r = p("Blade.Runner.2049.2017.PROPER.720p.WEBRip.x264.AAC-[YTS.MX]");
        assert_eq!(
            (r.title.as_str(), r.year),
            ("Blade Runner 2049", Some(2017))
        );
        assert!(r.proper);
        assert_eq!(
            (
                r.resolution.as_deref(),
                r.source.as_deref(),
                r.audio.as_deref()
            ),
            (Some("720p"), Some("webrip"), Some("aac"))
        );

        assert_eq!(
            p("Some.Movie.2023.HDCAM.x264-NOGRP").source.as_deref(),
            Some("cam")
        );
        assert_eq!(
            p("Movie.Title.2020.German.DL.1080p.BluRay.AVC-GROUP").languages,
            ["ger"]
        );
        // VOSTFR: the original audio, French subtitles.
        let r = p("Shogun.S01E01.VOSTFR.1080p.WEB.x264-GROUP");
        assert_eq!(
            (r.languages.len(), r.subtitles.as_slice()),
            (0, ["fre".to_owned()].as_slice())
        );
        // Short tags count after the title only.
        assert_eq!(p("Heat.1995.FR.1080p.BluRay.x264-GROUP").languages, ["fre"]);
        assert_eq!(
            p("Spa.Night.2016.1080p.WEB.x264-GROUP").languages,
            Vec::<String>::new()
        );
    }

    #[test]
    fn episodes_and_packs() {
        let r = p("Breaking.Bad.S01E02.720p.HDTV.x264-CTU");
        assert_eq!(
            (r.title.as_str(), r.season, r.episodes.as_slice()),
            ("Breaking Bad", Some(1), &[2][..])
        );
        assert_eq!(r.source.as_deref(), Some("hdtv"));

        let r = p("Show.Name.S02E01E02.1080p.WEB-DL.DDP5.1.H.264-NTb");
        assert_eq!((r.season, r.episodes.as_slice()), (Some(2), &[1, 2][..]));
        let r = p("Show Name S03E05-E07 1080p");
        assert_eq!(r.episodes, [5, 6, 7]);

        let r = p("The.Office.US.S05.1080p.BluRay.x265-RARBG");
        assert_eq!(
            (r.title.as_str(), r.season, r.episodes.len()),
            ("The Office US", Some(5), 0)
        );
        let r = p("Severance Season 1 Complete 2160p ATVP WEB-DL DV HDR DDP5.1 Atmos H.265");
        assert_eq!((r.title.as_str(), r.season), ("Severance", Some(1)));
        assert!(r.atmos && r.hdr.contains(&"dv".to_owned()));

        let r = p("Doctor.Who.2005.S13E03.1080p.WEB.h264-ETHEL");
        assert_eq!(
            (r.title.as_str(), r.year, r.season),
            ("Doctor Who", Some(2005), Some(13))
        );
        assert_eq!(r.source.as_deref(), Some("webdl"));
        let r = p("show.name.1x05.hdtv");
        assert_eq!((r.season, r.episodes.as_slice()), (Some(1), &[5][..]));
    }

    #[test]
    fn odd_names() {
        let r = p("Just A Title");
        assert_eq!(r.title, "Just A Title");
        assert_eq!(r.resolution, None);
        assert_eq!(p("Movie.Name.WEBRip.x264").title, "Movie Name");
        assert!(p("Some.Show.S01E01.REPACK.720p.HDTV-GRP").repack);
    }

    #[test]
    fn music_releases() {
        let hi_res = p("Sia - 1000 Forms of Fear (2014) [FLAC 24bit]");
        assert_eq!(hi_res.title, "Sia - 1000 Forms of Fear");
        assert_eq!(hi_res.year, Some(2014));
        assert_eq!(hi_res.audio.as_deref(), Some("flac"));
        assert_eq!(hi_res.bitrate.as_deref(), Some("24bit"));
        let no_year = p("Sia - 1000 Forms of Fear [MP3 320]");
        assert_eq!(no_year.title, "Sia - 1000 Forms of Fear");
        assert_eq!(no_year.bitrate.as_deref(), Some("320"));
        assert_eq!(
            p("Artist-Album-24-96-WEB-FLAC-2020-GRP").bitrate.as_deref(),
            Some("24bit")
        );
        assert_eq!(p("Movie.2020.1080p.x264").bitrate, None);
        assert!(hi_res.is_music());
        assert!(p("Artist - Album (2020) MP3").is_music());
        assert!(!p("Movie.2020.1080p.x264").is_music());
        assert!(!p("Movie.2020.1080p.BluRay.FLAC.x264-GRP").is_music());
        assert!(!p("Some.Movie.2020").is_music());
    }
}
