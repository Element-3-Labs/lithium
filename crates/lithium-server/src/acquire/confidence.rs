//! How sure Lithium is that a release is a wanted movie, show or album (0–100), with its reasons.
//!
//! Title 0–45, year 0–35, size against the runtime 0–10, season and episode fit 0–10. An exact
//! title with the year (or one off) always reaches 70, the default minimum; a different or missing
//! movie year, or a title only spelled close, stays below it.

use super::monitor::{Wanted, normalize};
use super::quality;
use super::release::ReleaseInfo;
use crate::metadata::scoring::similarity;

#[derive(Debug, Clone, PartialEq)]
pub struct Confidence {
    pub score: i64,
    pub reasons: Vec<&'static str>,
}

/// The release's title, its year cut off when the name puts it there ("Show 2019 S01E01").
fn found_title(info: &ReleaseInfo, wanted: &Wanted) -> (String, Option<i64>) {
    let title = normalize(&info.title);
    if let Some(year) = wanted.year
        && let Some(cut) = title.strip_suffix(&year.to_string())
        && !cut.is_empty()
    {
        return (cut.to_owned(), Some(year));
    }
    (title, info.year)
}

/// Title points: 45 exact, 40 the original or an alternative title, 10 spelled close, else 0.
/// An album's release starts with the artist and contains the album's title.
pub fn title(info: &ReleaseInfo, wanted: &Wanted) -> (i64, &'static str) {
    let wanted_title = normalize(&wanted.title);
    if wanted.kind == "album" {
        let found = normalize(&info.title);
        let artist = normalize(wanted.artist.as_deref().unwrap_or_default());
        // shortcut: albums match exactly only; close spellings would need the album part cut out of the name.
        let named = !artist.is_empty()
            && !wanted_title.is_empty()
            && found.starts_with(&artist)
            && found[artist.len()..].contains(&wanted_title);
        return if named {
            (45, "artist and album match")
        } else {
            (0, "artist or album differs")
        };
    }
    let (found, _) = found_title(info, wanted);
    let alternatives: Vec<String> = wanted
        .alt_titles
        .0
        .iter()
        .map(|t| normalize(t))
        .filter(|t| !t.is_empty())
        .collect();
    if found == wanted_title {
        (45, "title matches")
    } else if alternatives.contains(&found) {
        (40, "an alternative title matches")
    } else if !found.is_empty()
        && std::iter::once(&wanted_title)
            .chain(&alternatives)
            .any(|t| similarity(&found, t) >= 0.85)
    {
        (10, "title spelled close")
    } else {
        (0, "title differs")
    }
}

/// `episodes`: the show's known (season, episode) pairs.
pub fn confidence(
    info: &ReleaseInfo,
    size: Option<i64>,
    wanted: &Wanted,
    episodes: &[(i64, i64)],
) -> Confidence {
    let (title_points, title_reason) = title(info, wanted);
    let (_, year) = found_title(info, wanted);
    let (year_points, year_reason) = match (wanted.kind.as_str(), year, wanted.year) {
        ("album", ..) if title_points > 0 => (35, "artist matches"),
        ("album", ..) => (0, "artist differs"),
        (_, _, None) => (25, "year not known"),
        ("show", None, _) => (35, "no year, as usual for a show"),
        (_, Some(found), Some(wanted)) if found == wanted => (35, "year matches"),
        ("movie", Some(found), Some(wanted)) if (found - wanted).abs() == 1 => {
            (25, "year off by one")
        }
        (_, None, _) => (0, "no year"),
        _ => (0, "year differs"),
    };
    // A pack's size is shared by its season's episodes.
    let units = match (info.season, info.episodes.len()) {
        (Some(season), 0) => episodes.iter().filter(|(s, _)| *s == season).count(),
        (_, n) => n,
    }
    .max(1) as i64;
    let minutes = if wanted.kind == "movie" { 110 } else { 45 };
    let (size_points, size_reason) = match (
        size.filter(|s| *s > 0),
        quality::usual_mb_per_hour(quality::of(info)),
    ) {
        (Some(size), Some((low, high))) => {
            let per_hour = size / 1_048_576 / units * 60 / minutes;
            if (low..=high).contains(&per_hour) {
                (10, "size fits")
            } else if (low / 2..=high * 2).contains(&per_hour) {
                (5, "size a little off")
            } else {
                (0, "size doesn't fit")
            }
        }
        _ => (5, "size can't be judged"),
    };
    let has = |season: i64, episode: Option<i64>| {
        episodes
            .iter()
            .any(|(s, e)| *s == season && episode.is_none_or(|ep| ep == *e))
    };
    let (fit_points, fit_reason) = match (wanted.kind.as_str(), info.season) {
        ("show", Some(season)) if info.episodes.is_empty() => {
            if has(season, None) {
                (10, "season exists")
            } else {
                (0, "no such season")
            }
        }
        ("show", Some(season)) => {
            if info.episodes.iter().all(|e| has(season, Some(*e))) {
                (10, "episode exists")
            } else {
                (0, "no such episode")
            }
        }
        ("show", None) => (0, "no season in the name"),
        (_, None) => (10, "not an episode"),
        (_, Some(_)) => (0, "names an episode"),
    };
    Confidence {
        score: title_points + year_points + size_points + fit_points,
        reasons: vec![title_reason, year_reason, size_reason, fit_reason],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acquire::release::parse;
    use sqlx::types::Json;

    fn wanted(kind: &str, title: &str, year: Option<i64>) -> Wanted {
        Wanted {
            id: 1,
            library_id: 1,
            kind: kind.into(),
            provider: String::new(),
            provider_id: String::new(),
            title: title.into(),
            year,
            external_ids: Json(Default::default()),
            poster_url: None,
            quality_profile_id: None,
            monitor: "all".into(),
            added_at: String::new(),
            refreshed_at: None,
            cinema_date: None,
            digital_date: None,
            physical_date: None,
            release_date: None,
            artist: None,
            profile_id: None,
            indexer_ids: None,
            alt_titles: Json(Vec::new()),
        }
    }

    const GB: i64 = 1_073_741_824;

    fn score(name: &str, gb: f64, wanted: &Wanted, episodes: &[(i64, i64)]) -> i64 {
        confidence(
            &parse(name),
            Some((gb * GB as f64) as i64),
            wanted,
            episodes,
        )
        .score
    }

    #[test]
    fn movies() {
        let mut dune = wanted("movie", "Dune", Some(2021));
        let exact = confidence(
            &parse("Dune.2021.1080p.BluRay.x264-GRP"),
            Some(10 * GB),
            &dune,
            &[],
        );
        assert_eq!(exact.score, 100);
        assert_eq!(
            exact.reasons,
            [
                "title matches",
                "year matches",
                "size fits",
                "not an episode"
            ]
        );
        // What grabbed before (exact title, year within one, a plausible size) still reaches 70.
        assert!(score("Dune.2022.1080p.WEB-DL", 3.0, &dune, &[]) >= 70);
        assert!(score("Dune.2020.1080p.WEB-DL", 0.6, &dune, &[]) >= 70);
        assert!(
            confidence(&parse("Dune.2021.1080p.WEB-DL"), None, &dune, &[]).score >= 70,
            "an unknown size"
        );
        // A 200 MB "1080p" film: still the title, less sure.
        assert_eq!(score("Dune.2021.1080p.WEB-DL", 0.2, &dune, &[]), 90);
        // What didn't grab before stays below 70.
        assert!(score("Dune.1984.1080p.BluRay", 10.0, &dune, &[]) < 70);
        assert!(score("Dune.1080p.BluRay", 10.0, &dune, &[]) < 70);
        assert!(score("Dune.Part.Two.2024.1080p.BluRay", 10.0, &dune, &[]) < 70);
        assert!(score("Dune.S01E01.2021.1080p.WEB-DL", 1.0, &dune, &[]) < 100);
        // Spelled close: 65, grabbed only below the default minimum.
        let interstellar = wanted("movie", "Interstellar", Some(2014));
        assert_eq!(
            score("Interstelar.2014.1080p.BluRay", 10.0, &interstellar, &[]),
            65
        );
        // An alternative title (TMDB).
        dune.alt_titles = Json(vec!["Dune: Part One".into()]);
        let alt = confidence(
            &parse("Dune.Part.One.2021.1080p.BluRay"),
            Some(10 * GB),
            &dune,
            &[],
        );
        assert_eq!(alt.score, 95);
        assert_eq!(alt.reasons[0], "an alternative title matches");
    }

    #[test]
    fn shows() {
        let show = wanted("show", "Law & Order", Some(1990));
        let episodes = [(1, 1), (1, 2), (1, 3), (2, 1)];
        let ep = confidence(
            &parse("Law.and.Order.S01E02.720p.HDTV"),
            Some(GB / 2),
            &show,
            &episodes,
        );
        assert_eq!(ep.score, 100, "{:?}", ep.reasons);
        assert_eq!(ep.reasons[3], "episode exists");
        assert_eq!(
            score("Law.and.Order.1990.S01E02.720p.HDTV", 0.5, &show, &episodes),
            100
        );
        assert_eq!(
            score("Law.and.Order.S01E09.720p.HDTV", 0.5, &show, &episodes),
            90
        );
        // A pack is judged per episode: 1.5 GB for 3 episodes.
        assert_eq!(
            score("Law.and.Order.S01.720p.HDTV", 1.5, &show, &episodes),
            100
        );
        assert_eq!(
            score("Law.and.Order.S05.720p.HDTV", 1.5, &show, &episodes),
            90
        );
        assert!(score("Law.and.Order.2005.S01E02.720p.HDTV", 0.5, &show, &episodes) < 70);
        assert!(score("Law.and.Order.SVU.S01E02.720p.HDTV", 0.5, &show, &episodes) < 70);
    }

    #[test]
    fn albums() {
        let album = Wanted {
            artist: Some("Sia".into()),
            ..wanted("album", "1000 Forms of Fear", Some(2014))
        };
        assert_eq!(
            score("Sia - 1000 Forms of Fear (2014) [FLAC]", 0.3, &album, &[]),
            100
        );
        assert!(score("Sia - This Is Acting (2016) [FLAC]", 0.3, &album, &[]) < 70);
    }
}
