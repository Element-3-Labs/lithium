//! ListenBrainz: albums and EPs coming out (fresh releases), for the discover calendar.

use anyhow::Result;
use serde::Deserialize;

use super::Http;

/// The widest window around today fresh releases accept, in days.
pub const MAX_DAYS: i64 = 90;

/// An album or EP coming out (or out lately).
#[derive(Debug, Clone, PartialEq)]
pub struct Release {
    pub date: String,
    /// The MusicBrainz release group, which the wanted list takes.
    pub release_group: String,
    pub title: String,
    pub artist: String,
    /// Its cover (Cover Art Archive, the release ListenBrainz checked has one).
    pub cover: Option<String>,
}

#[derive(Deserialize)]
struct Payload {
    payload: Releases,
}
#[derive(Deserialize)]
struct Releases {
    #[serde(default)]
    releases: Vec<Fresh>,
}
#[derive(Deserialize)]
struct Fresh {
    release_date: Option<String>,
    release_group_mbid: Option<String>,
    release_name: Option<String>,
    artist_credit_name: Option<String>,
    caa_release_mbid: Option<String>,
    release_group_primary_type: Option<String>,
}

/// Albums and EPs of a fresh-releases answer between `from` and `to` (included), each once.
fn parse(found: Vec<Fresh>, cover_art: &str, from: &str, to: &str) -> Vec<Release> {
    let mut out: Vec<Release> = Vec::new();
    for r in found {
        let (Some(date), Some(group), Some(title)) =
            (r.release_date, r.release_group_mbid, r.release_name)
        else {
            continue;
        };
        let kept = matches!(
            r.release_group_primary_type.as_deref(),
            Some("Album" | "EP")
        );
        if !kept
            || date.as_str() < from
            || date.as_str() > to
            || out.iter().any(|o| o.release_group == group)
        {
            continue;
        }
        out.push(Release {
            date,
            cover: r
                .caa_release_mbid
                .map(|id| format!("{cover_art}/release/{id}/front-250")),
            release_group: group,
            title,
            artist: r.artist_credit_name.unwrap_or_default(),
        });
    }
    out
}

/// Albums and EPs released between `from` and `to` (`YYYY-MM-DD`), asking a window of `days`
/// around today on the side(s) the range falls on.
pub async fn fresh_releases(
    http: &Http,
    days: i64,
    past: bool,
    future: bool,
    from: &str,
    to: &str,
) -> Result<Vec<Release>> {
    let request = http
        .client
        .get(format!(
            "{}/1/explore/fresh-releases/",
            http.urls.listenbrainz_api
        ))
        .query(&[
            ("days", days.clamp(1, MAX_DAYS).to_string()),
            ("sort", "release_date".into()),
            ("past", past.to_string()),
            ("future", future.to_string()),
        ]);
    // Same pace as MusicBrainz: both are MetaBrainz services.
    let found: Option<Payload> = http
        .json_limited(request, Some(&http.musicbrainz_limit))
        .await?;
    Ok(parse(
        found.map(|f| f.payload.releases).unwrap_or_default(),
        &http.urls.cover_art,
        from,
        to,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_albums_and_eps_of_the_range_once() {
        let found: Payload = serde_json::from_str(
            r#"{"payload":{"releases":[
              {"release_date":"2026-12-04","release_group_mbid":"a","release_name":"Album","artist_credit_name":"Air","caa_release_mbid":"r1","release_group_primary_type":"Album"},
              {"release_date":"2026-12-04","release_group_mbid":"a","release_name":"Album (deluxe)","artist_credit_name":"Air","release_group_primary_type":"Album"},
              {"release_date":"2026-12-05","release_group_mbid":"s","release_name":"Single","artist_credit_name":"Air","release_group_primary_type":"Single"},
              {"release_date":"2026-12-06","release_group_mbid":"e","release_name":"EP","artist_credit_name":"Moby","release_group_primary_type":"EP"},
              {"release_date":"2026-12-20","release_group_mbid":"l","release_name":"Later","artist_credit_name":"Moby","release_group_primary_type":"Album"},
              {"release_group_mbid":"n","release_name":"No date","release_group_primary_type":"Album"}
            ]}}"#,
        )
        .unwrap();
        let kept = parse(
            found.payload.releases,
            "https://caa",
            "2026-12-01",
            "2026-12-07",
        );
        assert_eq!(
            kept.iter()
                .map(|r| r.release_group.as_str())
                .collect::<Vec<_>>(),
            ["a", "e"]
        );
        assert_eq!(
            kept[0].cover.as_deref(),
            Some("https://caa/release/r1/front-250")
        );
        assert_eq!(kept[1].cover, None);
        assert_eq!(kept[1].artist, "Moby");
    }
}
