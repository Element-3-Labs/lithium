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
    pub min_mb_per_hour: Option<i64>,
    pub max_mb_per_hour: Option<i64>,
    pub min_seeders: i64,
    pub preferred: Vec<PreferredTerm>,
    pub rejected: Vec<String>,
}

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

/// Decides on one release. `runtime` is in minutes (the whole pack's for season packs).
pub fn evaluate(
    release: &Release,
    rules: &ProfileRules,
    runtime: i64,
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
        let mb_per_hour = size / 1_048_576 * 60 / runtime.max(1);
        if rules.min_mb_per_hour.is_some_and(|min| mb_per_hour < min) {
            rejections.push("Too small for its runtime".into());
        }
        if rules.max_mb_per_hour.is_some_and(|max| mb_per_hour > max) {
            rejections.push("Too large for its runtime".into());
        }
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
    let score = quality::rank(id) as i64 * 1000
        + preferred
        + if info.proper || info.repack { 50 } else { 0 }
        + release.seeders.unwrap_or(0).min(100);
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
            min_mb_per_hour: Some(1000),
            max_mb_per_hour: Some(40_000),
            min_seeders: 2,
            preferred: vec![PreferredTerm {
                term: "Atmos".into(),
                score: 30,
            }],
            rejected: vec!["x265 10bit".into(), "hc".into()],
        }
    }

    #[test]
    fn accepts_and_rejects_with_reasons() {
        let r = rules();
        let good = evaluate(
            &release("Movie.2020.1080p.BluRay.x264.Atmos-GRP", 12.0, 50),
            &r,
            120,
            None,
        );
        assert!(good.accepted, "{:?}", good.rejections);
        assert_eq!(good.quality, "bluray-1080p");

        let reasons = |title: &str, gb: f64, seeders: i64| {
            evaluate(&release(title, gb, seeders), &r, 120, None).rejections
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
                120,
                None
            )
            .accepted
        );
        assert_eq!(
            reasons("Movie.2020.1080p.WEB-DL.x264", 0.5, 50),
            ["Too small for its runtime"]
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
                120,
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
            120,
            have("webdl-1080p"),
        );
        assert!(upgrade.accepted);
        let same = evaluate(
            &release("Movie.2020.1080p.WEB-DL.x264", 6.0, 50),
            &r,
            120,
            have("webdl-1080p"),
        );
        assert_eq!(same.rejections, ["Not an upgrade over WEB-DL 1080p"]);
        let proper = evaluate(
            &release("Movie.2020.PROPER.1080p.WEB-DL.x264", 6.0, 50),
            &r,
            120,
            have("webdl-1080p"),
        );
        assert!(proper.accepted, "a proper of the same quality replaces it");
        let past = evaluate(
            &release("Movie.2020.2160p.BluRay.REMUX.HEVC", 60.0, 50),
            &r,
            120,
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
            120,
            None,
        );
        let plain = evaluate(
            &release("Movie.2020.1080p.BluRay.x264", 12.0, 10),
            &r,
            120,
            None,
        );
        let web = evaluate(
            &release("Movie.2020.1080p.WEB-DL.x264.Atmos", 8.0, 100),
            &r,
            120,
            None,
        );
        assert!(atmos.score > plain.score && plain.score > web.score);
    }
}
