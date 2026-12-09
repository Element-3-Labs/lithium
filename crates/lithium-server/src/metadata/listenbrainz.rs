//! ListenBrainz: albums and EPs coming out (fresh releases), for the discover calendar, and
//! artists similar to an artist, for radios.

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

/// One recording of LB Radio's answer: which similar artist it is by.
#[derive(Deserialize)]
struct SimilarRecording {
    similar_artist_mbid: String,
    #[serde(default)]
    total_listen_count: Option<i64>,
}

/// The similar artists of an LB Radio answer (MusicBrainz ids), most listened first, without the
/// artist itself, at most `max`.
fn parse_similar(
    found: std::collections::HashMap<String, Vec<SimilarRecording>>,
    mbid: &str,
    max: usize,
) -> Vec<String> {
    let mut artists: Vec<(i64, String)> = found
        .into_values()
        .filter_map(|list| list.into_iter().next())
        .filter(|s| s.similar_artist_mbid != mbid)
        .map(|s| (s.total_listen_count.unwrap_or(0), s.similar_artist_mbid))
        .collect();
    artists.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    artists.dedup_by(|a, b| a.1 == b.1);
    artists.into_iter().take(max).map(|(_, id)| id).collect()
}

/// Artists ListenBrainz finds similar to the artist `mbid` (MusicBrainz ids), most listened first.
/// Only a MusicBrainz id (hex digits and dashes) goes into the address.
pub async fn similar_artists(http: &Http, mbid: &str) -> Result<Vec<String>> {
    if mbid.is_empty() || !mbid.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        return Ok(Vec::new());
    }
    let request = http
        .client
        .get(format!(
            "{}/1/lb-radio/artist/{mbid}",
            http.urls.listenbrainz_api
        ))
        .query(&[
            ("mode", "easy"),
            ("max_similar_artists", "25"),
            ("max_recordings_per_artist", "1"),
            ("pop_begin", "0"),
            ("pop_end", "100"),
        ]);
    let found: Option<std::collections::HashMap<String, Vec<SimilarRecording>>> = http
        .json_limited(request, Some(&http.musicbrainz_limit))
        .await?;
    Ok(parse_similar(found.unwrap_or_default(), mbid, 25))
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

    #[test]
    fn similar_artists_most_listened_first_without_the_artist() {
        let found = serde_json::from_str(
            r#"{"a":[{"similar_artist_mbid":"a","total_listen_count":99}],
                "b":[{"similar_artist_mbid":"b","total_listen_count":5},{"similar_artist_mbid":"b","total_listen_count":1}],
                "c":[{"similar_artist_mbid":"c","total_listen_count":50}],
                "d":[]}"#,
        )
        .unwrap();
        assert_eq!(parse_similar(found, "a", 25), ["c", "b"]);
    }
}
