//! Accepting or rejecting releases against a quality profile, with plain reasons.

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::indexer::Release;
use super::quality;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct PreferredTerm {
    pub term: String,
    pub score: i64,
}

/// What a quality profile asks for.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct ProfileRules {
    /// Allowed quality ids.
    pub qualities: Vec<String>,
    /// No upgrades once a file has this quality.
    pub cutoff: String,
    /// Accepted audio languages (ISO 639-2); empty accepts any.
    pub languages: Vec<String>,
    /// Size limits in MB: a movie, one episode (a pack's size shared by its episodes), an album.
    pub movie_min_mb: Option<i64>,
    pub movie_max_mb: Option<i64>,
    pub episode_min_mb: Option<i64>,
    pub episode_max_mb: Option<i64>,
    pub album_min_mb: Option<i64>,
    pub album_max_mb: Option<i64>,
    pub min_seeders: i64,
    /// Automatic grabs need at least this confidence that the release is the title (0–100).
    pub min_confidence: i64,
    /// Hours to wait for a release at the cutoff after the first fitting one appears.
    pub delay_hours: i64,
    pub max_age_days: Option<i64>,
    pub preferred: Vec<PreferredTerm>,
    pub rejected: Vec<String>,
    /// At least one must appear; empty: none needed.
    pub required: Vec<String>,
    pub groups_preferred: Vec<String>,
    pub groups_blocked: Vec<String>,
    /// Ids from [`CODECS`] and [`HDR`].
    pub codecs_blocked: Vec<String>,
    pub hdr_blocked: Vec<String>,
}

/// Video codecs a profile can block: id (as parsed), name.
pub const CODECS: [(&str, &str); 6] = [
    ("h264", "H.264"),
    ("hevc", "HEVC"),
    ("av1", "AV1"),
    ("vc1", "VC-1"),
    ("mpeg2", "MPEG-2"),
    ("xvid", "Xvid"),
];

/// HDR formats a profile can block. `dv-only`: Dolby Vision without an HDR10 fallback.
pub const HDR: [(&str, &str); 4] = [
    ("dv-only", "Dolby Vision without HDR10"),
    ("dv", "Dolby Vision"),
    ("hdr10plus", "HDR10+"),
    ("hlg", "HLG"),
];

/// Preferred release groups add this to the score.
const PREFERRED_GROUP: i64 = 100;

#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Decision {
    pub accepted: bool,
    pub quality: String,
    /// Why it was rejected, in plain words.
    pub rejections: Vec<String>,
    pub score: i64,
}

/// What we already have, for upgrade decisions.
#[derive(Debug, Clone, Copy)]
pub struct Existing<'a> {
    pub quality: &'a str,
    pub proper: bool,
}

/// The audio languages a release is in: those its name gives, else the original (taken as English).
pub fn audio_languages(info: &super::release::ReleaseInfo) -> Vec<&str> {
    if info.languages.is_empty() {
        vec!["eng"]
    } else {
        info.languages.iter().map(String::as_str).collect()
    }
}

/// Whether a release is in one of `wanted` (empty: any language). MULTi always is.
pub fn speaks(info: &super::release::ReleaseInfo, wanted: &[String]) -> bool {
    let languages = audio_languages(info);
    wanted.is_empty()
        || languages.contains(&"mul")
        || languages.iter().any(|l| wanted.iter().any(|w| w == l))
}

fn contains_word(title: &str, term: &str) -> bool {
    let normalize = |s: &str| {
        s.to_lowercase()
            .chars()
            .map(|c| if c.is_alphanumeric() { c } else { ' ' })
            .collect::<String>()
    };
    let title = format!(
        " {} ",
        normalize(title)
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    );
    let term = normalize(term)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    !term.is_empty() && title.contains(&format!(" {term} "))
}

/// "0.4 GB", "1 GB".
fn gb(mb: i64) -> String {
    let gb = format!("{:.1}", mb as f64 / 1024.0);
    format!("{} GB", gb.strip_suffix(".0").unwrap_or(&gb))
}

/// Days since an indexer's date (RFC 3339, or RFC 2822 as Torznab gives it).
fn age_days(published: &str) -> Option<i64> {
    let date = chrono::DateTime::parse_from_rfc3339(published)
        .or_else(|_| chrono::DateTime::parse_from_rfc2822(published))
        .ok()?;
    Some((chrono::Utc::now() - date.to_utc()).num_days())
}

/// Decides on one release. `kind`: movie, show or album; `episodes`: how many a season pack
/// holds (its size is shared by them); `confidence`: how sure it's the wanted title, when judged for one.
pub fn evaluate(
    release: &Release,
    rules: &ProfileRules,
    kind: &str,
    episodes: i64,
    confidence: Option<i64>,
    existing: Option<Existing>,
) -> Decision {
    let info = &release.info;
    let id = quality::of(info);
    let mut rejections = Vec::new();
    if !rules.qualities.iter().any(|q| q == id) {
        rejections.push(format!("Not an allowed quality: {}", quality::label(id)));
    }
    if !speaks(info, &rules.languages) {
        rejections.push(format!(
            "Not in an accepted language ({})",
            audio_languages(info).join(", ")
        ));
    }
    if let Some(size) = release.size.filter(|s| *s > 0) {
        let (what, min, max, units) = match kind {
            "show" => (
                "an episode",
                rules.episode_min_mb,
                rules.episode_max_mb,
                match info.episodes.len() {
                    0 => episodes.max(1),
                    n => n as i64,
                },
            ),
            "album" => ("an album", rules.album_min_mb, rules.album_max_mb, 1),
            _ => ("a movie", rules.movie_min_mb, rules.movie_max_mb, 1),
        };
        let mb = size / 1_048_576 / units;
        if let Some(min) = min.filter(|min| mb < *min) {
            rejections.push(format!(
                "Too small for {what} ({}, at least {})",
                gb(mb),
                gb(min)
            ));
        }
        if let Some(max) = max.filter(|max| mb > *max) {
            rejections.push(format!(
                "Too large for {what} ({}, at most {})",
                gb(mb),
                gb(max)
            ));
        }
    }
    if let Some(confidence) = confidence.filter(|c| *c < rules.min_confidence) {
        rejections.push(format!(
            "Not sure it's this title (confidence {confidence}, needs {})",
            rules.min_confidence
        ));
    }
    if release.protocol == "torrent" && release.seeders.unwrap_or(0) < rules.min_seeders {
        rejections.push(format!("Fewer than {} seeders", rules.min_seeders));
    }
    if let Some(term) = rules
        .rejected
        .iter()
        .find(|t| contains_word(&release.title, t))
    {
        rejections.push(format!("Contains a rejected word: {term}"));
    }
    if !rules.required.is_empty()
        && !rules
            .required
            .iter()
            .any(|t| contains_word(&release.title, t))
    {
        rejections.push(format!(
            "Missing a required word: {}",
            rules.required.join(", ")
        ));
    }
    let group = info.group.as_deref().unwrap_or_default();
    let in_groups = |groups: &[String]| groups.iter().any(|g| g.eq_ignore_ascii_case(group));
    if !group.is_empty() && in_groups(&rules.groups_blocked) {
        rejections.push(format!("Release group {group} is blocked"));
    }
    if let Some((_, name)) = CODECS.iter().find(|(id, _)| {
        info.codec.as_deref() == Some(*id) && rules.codecs_blocked.iter().any(|b| b == id)
    }) {
        rejections.push(format!("{name} is blocked"));
    }
    let has_hdr = |id: &str| info.hdr.iter().any(|h| h == id);
    if let Some((_, name)) = HDR.iter().find(|(id, _)| {
        rules.hdr_blocked.iter().any(|b| b == id)
            && match *id {
                "dv-only" => has_hdr("dv") && !has_hdr("hdr10") && !has_hdr("hdr10plus"),
                id => has_hdr(id),
            }
    }) {
        rejections.push(format!("{name} is blocked"));
    }
    if let (Some(max), Some(age)) = (
        rules.max_age_days,
        release.published.as_deref().and_then(age_days),
    ) && age > max
    {
        rejections.push(format!("Released {age} days ago (at most {max})"));
    }
    if release.download.is_none() {
        rejections.push("No download link".into());
    }
    if let Some(existing) = existing {
        let (have, offered) = (quality::rank(existing.quality), quality::rank(id));
        if have >= quality::rank(&rules.cutoff)
            && !(offered == have && (info.proper || info.repack) && !existing.proper)
        {
            rejections.push("The file already meets the profile's cutoff".into());
        } else if offered < have
            || (offered == have && !((info.proper || info.repack) && !existing.proper))
        {
            rejections.push(format!(
                "Not an upgrade over {}",
                quality::label(existing.quality)
            ));
        }
    }
    let preferred: i64 = rules
        .preferred
        .iter()
        .filter(|p| contains_word(&release.title, &p.term))
        .map(|p| p.score)
        .sum();
    // The indexer's priority (1 first, 50 last) breaks ties.
    let score = quality::rank(id) as i64 * 1000
        + preferred
        + if in_groups(&rules.groups_preferred) && !group.is_empty() {
            PREFERRED_GROUP
        } else {
            0
        }
        + if info.proper || info.repack { 50 } else { 0 }
        + release.seeders.unwrap_or(0).min(100)
        + (50 - release.priority).clamp(0, 49);
    Decision {
        accepted: rejections.is_empty(),
        quality: id.to_owned(),
        rejections,
        score,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acquire::release::parse;

    fn release(title: &str, size_gb: f64, seeders: i64) -> Release {
        Release {
            indexer_id: 1,
            indexer: "T".into(),
            protocol: "torrent".into(),
            title: title.into(),
            guid: title.into(),
            download: Some("magnet:?xt=urn:btih:x".into()),
            info_hash: None,
            size: Some((size_gb * 1_073_741_824.0) as i64),
            seeders: Some(seeders),
            peers: None,
            published: None,
            priority: 25,
            imdb_id: None,
            tvdb_id: None,
            info: parse(title),
        }
    }

    fn rules() -> ProfileRules {
        ProfileRules {
            qualities: vec![
                "webdl-1080p".into(),
                "bluray-1080p".into(),
                "remux-2160p".into(),
                "webdl-720p".into(),
            ],
            cutoff: "bluray-1080p".into(),
            languages: vec!["eng".into(), "fre".into()],
            movie_min_mb: Some(2000),
            movie_max_mb: Some(80_000),
            min_seeders: 2,
            min_confidence: 70,
            preferred: vec![PreferredTerm {
                term: "Atmos".into(),
                score: 30,
            }],
            rejected: vec!["x265 10bit".into(), "hc".into()],
            ..Default::default()
        }
    }

    #[test]
    fn accepts_and_rejects_with_reasons() {
        let r = rules();
        let good = evaluate(
            &release("Movie.2020.1080p.BluRay.x264.Atmos-GRP", 12.0, 50),
            &r,
            "movie",
            1,
            None,
            None,
        );
        assert!(good.accepted, "{:?}", good.rejections);
        assert_eq!(good.quality, "bluray-1080p");

        let reasons = |title: &str, gb: f64, seeders: i64| {
            evaluate(&release(title, gb, seeders), &r, "movie", 1, None, None).rejections
        };
        assert_eq!(
            reasons("Movie.2020.720p.HDTV.x264", 4.0, 50),
            ["Not an allowed quality: HDTV 720p"]
        );
        assert_eq!(
            reasons("Movie.2020.GERMAN.1080p.WEB-DL.x264", 6.0, 50),
            ["Not in an accepted language (ger)"]
        );
        assert!(
            evaluate(
                &release("Movie.2020.MULTi.1080p.WEB-DL.x264", 6.0, 50),
                &r,
                "movie",
                1,
                None,
                None
            )
            .accepted
        );
        assert_eq!(
            reasons("Movie.2020.1080p.WEB-DL.x264", 0.5, 50),
            ["Too small for a movie (0.5 GB, at least 2 GB)"]
        );
        assert_eq!(
            reasons("Movie.2020.1080p.WEB-DL.x264", 6.0, 1),
            ["Fewer than 2 seeders"]
        );
        assert_eq!(
            reasons("Movie.2020.1080p.WEB-DL.HC.x264", 6.0, 50),
            ["Contains a rejected word: hc"]
        );
        // "hc" as a whole word only.
        assert!(
            evaluate(
                &release("Movie.Archcorp.2020.1080p.WEB-DL.x264", 6.0, 50),
                &r,
                "movie",
                1,
                None,
                None
            )
            .accepted
        );
    }

    #[test]
    fn upgrades_stop_at_the_cutoff() {
        let r = rules();
        let have = |q| {
            Some(Existing {
                quality: q,
                proper: false,
            })
        };
        let upgrade = evaluate(
            &release("Movie.2020.1080p.BluRay.x264", 12.0, 50),
            &r,
            "movie",
            1,
            None,
            have("webdl-1080p"),
        );
        assert!(upgrade.accepted);
        let same = evaluate(
            &release("Movie.2020.1080p.WEB-DL.x264", 6.0, 50),
            &r,
            "movie",
            1,
            None,
            have("webdl-1080p"),
        );
        assert_eq!(same.rejections, ["Not an upgrade over WEB-DL 1080p"]);
        let proper = evaluate(
            &release("Movie.2020.PROPER.1080p.WEB-DL.x264", 6.0, 50),
            &r,
            "movie",
            1,
            None,
            have("webdl-1080p"),
        );
        assert!(proper.accepted, "a proper of the same quality replaces it");
        let past = evaluate(
            &release("Movie.2020.2160p.BluRay.REMUX.HEVC", 60.0, 50),
            &r,
            "movie",
            1,
            None,
            have("bluray-1080p"),
        );
        assert_eq!(
            past.rejections,
            ["The file already meets the profile's cutoff"]
        );
    }

    #[test]
    fn scores_rank_quality_then_preferences() {
        let r = rules();
        let atmos = evaluate(
            &release("Movie.2020.1080p.BluRay.x264.Atmos", 12.0, 10),
            &r,
            "movie",
            1,
            None,
            None,
        );
        let plain = evaluate(
            &release("Movie.2020.1080p.BluRay.x264", 12.0, 10),
            &r,
            "movie",
            1,
            None,
            None,
        );
        let web = evaluate(
            &release("Movie.2020.1080p.WEB-DL.x264.Atmos", 8.0, 100),
            &r,
            "movie",
            1,
            None,
            None,
        );
        assert!(atmos.score > plain.score && plain.score > web.score);
    }

    #[test]
    fn more_rules_reject_with_reasons() {
        let r = ProfileRules {
            episode_min_mb: Some(300),
            episode_max_mb: Some(3000),
            album_max_mb: Some(2000),
            required: vec!["MULTi".into(), "VOSTFR".into()],
            groups_blocked: vec!["yify".into()],
            codecs_blocked: vec!["av1".into()],
            hdr_blocked: vec!["dv-only".into()],
            max_age_days: Some(180),
            languages: vec![],
            ..rules()
        };
        let judge = |title: &str, gb: f64, kind: &str, episodes: i64| {
            evaluate(&release(title, gb, 50), &r, kind, episodes, Some(90), None).rejections
        };
        assert!(judge("Movie.2020.MULTi.1080p.WEB-DL.x264", 6.0, "movie", 1).is_empty());
        assert_eq!(
            judge("Movie.2020.1080p.WEB-DL.x264", 6.0, "movie", 1),
            ["Missing a required word: MULTi, VOSTFR"]
        );
        assert_eq!(
            judge("Movie.2020.MULTi.1080p.WEB-DL.x264-YIFY", 6.0, "movie", 1),
            ["Release group YIFY is blocked"]
        );
        assert_eq!(
            judge("Movie.2020.MULTi.1080p.WEB-DL.AV1", 6.0, "movie", 1),
            ["AV1 is blocked"]
        );
        assert_eq!(
            judge(
                "Movie.2020.MULTi.2160p.BluRay.REMUX.DV.HEVC",
                16.0,
                "movie",
                1
            ),
            ["Dolby Vision without HDR10 is blocked"]
        );
        assert!(
            judge(
                "Movie.2020.MULTi.2160p.BluRay.REMUX.DV.HDR10.HEVC",
                16.0,
                "movie",
                1
            )
            .is_empty()
        );
        // A pack's size is shared by its episodes: 20 GB for 10 is 2 GB each.
        assert!(judge("Show.S01.MULTi.1080p.WEB-DL.x264", 20.0, "show", 10).is_empty());
        assert_eq!(
            judge("Show.S01.MULTi.1080p.WEB-DL.x264", 40.0, "show", 10),
            ["Too large for an episode (4 GB, at most 2.9 GB)"]
        );
        assert_eq!(
            judge("Show.S01E01.MULTi.720p.WEB-DL.x264", 0.1, "show", 1),
            ["Too small for an episode (0.1 GB, at least 0.3 GB)"]
        );
        let mut old = release("Movie.2020.MULTi.1080p.WEB-DL.x264", 6.0, 50);
        old.published = Some((chrono::Utc::now() - chrono::Duration::days(400)).to_rfc2822());
        assert_eq!(
            evaluate(&old, &r, "movie", 1, None, None).rejections,
            ["Released 400 days ago (at most 180)"]
        );
        let unsure = evaluate(
            &release("Movie.2020.MULTi.1080p.WEB-DL.x264", 6.0, 50),
            &r,
            "movie",
            1,
            Some(54),
            None,
        );
        assert_eq!(
            unsure.rejections,
            ["Not sure it's this title (confidence 54, needs 70)"]
        );
    }

    #[test]
    fn preferred_groups_and_indexer_priority_break_ties() {
        let r = ProfileRules {
            groups_preferred: vec!["NTb".into()],
            ..rules()
        };
        let score = |title: &str, priority: i64| {
            let mut release = release(title, 6.0, 10);
            release.priority = priority;
            evaluate(&release, &r, "movie", 1, None, None).score
        };
        let plain = score("Movie.2020.1080p.WEB-DL.x264-GRP", 25);
        assert!(score("Movie.2020.1080p.WEB-DL.x264-NTB", 25) > plain);
        assert!(score("Movie.2020.1080p.WEB-DL.x264-GRP", 1) > plain);
        assert!(score("Movie.2020.1080p.WEB-DL.x264-GRP", 50) < plain);
    }
}
