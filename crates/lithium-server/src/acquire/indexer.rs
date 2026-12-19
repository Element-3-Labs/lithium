//! Torznab and Newznab clients: capabilities, search, and feed parsing.

use std::collections::BTreeMap;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use quick_xml::Reader;
use quick_xml::events::Event;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::release::{self, ReleaseInfo};

/// How long one indexer may take to answer a search.
pub const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum IndexerKind {
    Torznab,
    Newznab,
    /// A site run from a definition (see [`super::cardigann`]).
    Cardigann,
}

/// Which parameters each search type supports, from `t=caps`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Caps {
    #[serde(default)]
    pub search: Vec<String>,
    #[serde(default)]
    pub movie: Vec<String>,
    #[serde(default)]
    pub tv: Vec<String>,
    #[serde(default)]
    pub audio: Vec<String>,
}

/// A release an indexer offers.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Release {
    pub indexer_id: i64,
    pub indexer: String,
    /// `torrent` or `usenet`.
    pub protocol: String,
    pub title: String,
    pub guid: String,
    /// Magnet link, or the `.torrent` / `.nzb` URL.
    pub download: Option<String>,
    pub info_hash: Option<String>,
    pub size: Option<i64>,
    pub seeders: Option<i64>,
    pub peers: Option<i64>,
    pub published: Option<String>,
    /// Its indexer's priority, 1 (first) to 50: breaks ties between equal releases.
    pub priority: i64,
    pub imdb_id: Option<String>,
    pub tvdb_id: Option<String>,
    pub info: ReleaseInfo,
}

impl Release {
    /// A row some sites send when they find nothing ("No results returned"): its info hash is all
    /// zeros, so it can't be downloaded.
    pub fn is_placeholder(&self) -> bool {
        let zeros = |hash: &str| !hash.is_empty() && hash.chars().all(|c| c == '0');
        self.info_hash.as_deref().is_some_and(zeros)
            || self
                .download
                .as_deref()
                .and_then(|link| link.split("urn:btih:").nth(1))
                .is_some_and(|rest| zeros(rest.split('&').next().unwrap_or_default()))
    }
}

/// What to look for.
#[derive(Debug, Clone, Default, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SearchQuery {
    /// Free text.
    pub q: Option<String>,
    /// `movie`, `show` or `album`; with ids (or an artist), uses the indexer's movie, TV or audio search.
    pub kind: Option<String>,
    /// Albums: the artist and the album title.
    pub artist: Option<String>,
    pub album: Option<String>,
    pub imdb: Option<String>,
    pub tmdb: Option<String>,
    pub tvdb: Option<String>,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    /// Quality profile to judge releases with.
    pub profile: Option<i64>,
    /// The audio languages wanted (a streaming library's or a person's); empty: any. Indexers
    /// keeping none of them aren't searched. Set by the server, not the API.
    #[serde(skip)]
    pub languages: Vec<String>,
}

/// The API endpoint: the URL as given when it ends in `/api`, else with `/api` added.
pub fn endpoint(url: &str) -> String {
    let url = url.trim_end_matches('/');
    if url.ends_with("/api") {
        url.to_owned()
    } else {
        format!("{url}/api")
    }
}

/// Query parameters for one indexer, using its id searches when it supports them.
pub fn params(query: &SearchQuery, caps: &Caps, categories: &[i64]) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let mut push = |k: &str, v: String| out.push((k.to_owned(), v));
    let supports = |list: &[String], p: &str| list.iter().any(|x| x == p);
    let text = query.q.clone().unwrap_or_default();
    let default_cats: &[i64] = match query.kind.as_deref() {
        Some("movie") => &[2000],
        Some("show") => &[5000],
        Some("album") => &[3000],
        _ => &[],
    };
    // An indexer set up for films and TV keeps its categories for those; albums only take its audio ones.
    let audio_cats: Vec<i64> = categories
        .iter()
        .copied()
        .filter(|c| (3000..4000).contains(c))
        .collect();
    let cats = match query.kind.as_deref() {
        Some("album") if audio_cats.is_empty() => default_cats,
        Some("album") => &audio_cats[..],
        _ if categories.is_empty() => default_cats,
        _ => categories,
    };
    match query.kind.as_deref() {
        Some("movie") if !caps.movie.is_empty() => {
            push("t", "movie".into());
            if let Some(imdb) = query
                .imdb
                .as_ref()
                .filter(|_| supports(&caps.movie, "imdbid"))
            {
                push("imdbid", imdb.trim_start_matches("tt").to_owned());
            } else if let Some(tmdb) = query
                .tmdb
                .as_ref()
                .filter(|_| supports(&caps.movie, "tmdbid"))
            {
                push("tmdbid", tmdb.clone());
            } else {
                push("q", text);
            }
        }
        Some("show") if !caps.tv.is_empty() => {
            push("t", "tvsearch".into());
            if let Some(tvdb) = query.tvdb.as_ref().filter(|_| supports(&caps.tv, "tvdbid")) {
                push("tvdbid", tvdb.clone());
            } else {
                push("q", text);
            }
            if let Some(season) = query.season {
                push("season", season.to_string());
            }
            if let Some(episode) = query.episode {
                push("ep", episode.to_string());
            }
        }
        Some("album") if !caps.audio.is_empty() && query.artist.is_some() => {
            push("t", "music".into());
            for (key, value) in [("artist", &query.artist), ("album", &query.album)] {
                if let Some(value) = value.as_ref().filter(|_| supports(&caps.audio, key)) {
                    push(key, value.clone());
                }
            }
            if !supports(&caps.audio, "artist") {
                push("q", text);
            }
        }
        _ => {
            push("t", "search".into());
            // Without TV search, the episode goes into the text: "Show S01E02".
            let text = match (query.season, query.episode) {
                (Some(s), Some(e)) => format!("{text} S{s:02}E{e:02}"),
                (Some(s), None) => format!("{text} S{s:02}"),
                _ => text,
            };
            push("q", text.trim().to_owned());
        }
    }
    if !cats.is_empty() {
        push(
            "cat",
            cats.iter()
                .map(i64::to_string)
                .collect::<Vec<_>>()
                .join(","),
        );
    }
    out
}

fn attr(e: &quick_xml::events::BytesStart, key: &str) -> Option<String> {
    e.try_get_attribute(key).ok().flatten().and_then(|a| {
        a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
            .ok()
            .map(|v| v.into_owned())
    })
}

/// Parses `t=caps`.
pub fn parse_caps(xml: &str) -> Result<Caps> {
    let mut reader = Reader::from_str(xml);
    let mut caps = Caps::default();
    let mut seen_root = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e) | Event::Empty(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                match name.as_str() {
                    "caps" => seen_root = true,
                    "error" => bail!(
                        "{}",
                        attr(&e, "description").unwrap_or_else(|| "indexer error".into())
                    ),
                    "search" | "movie-search" | "tv-search" | "audio-search" => {
                        if attr(&e, "available").as_deref() != Some("yes") {
                            continue;
                        }
                        let params: Vec<String> = attr(&e, "supportedParams")
                            .unwrap_or_else(|| "q".into())
                            .split(',')
                            .map(|p| p.trim().to_lowercase())
                            .filter(|p| !p.is_empty())
                            .collect();
                        match name.as_str() {
                            "search" => caps.search = params,
                            "movie-search" => caps.movie = params,
                            "audio-search" => caps.audio = params,
                            _ => caps.tv = params,
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => bail!("unreadable capabilities: {e}"),
            _ => {}
        }
    }
    if !seen_root {
        bail!("not a Torznab/Newznab endpoint (no <caps>)");
    }
    Ok(caps)
}

/// Parses a search feed (RSS with `torznab:attr` / `newznab:attr`).
pub fn parse_feed(
    xml: &str,
    indexer_id: i64,
    indexer: &str,
    kind: IndexerKind,
) -> Result<Vec<Release>> {
    let mut reader = Reader::from_str(xml);
    let mut releases = Vec::new();
    let mut item: Option<BTreeMap<String, String>> = None;
    let mut path: Vec<String> = Vec::new();
    let mut text = String::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                if name == "item" {
                    item = Some(BTreeMap::new());
                }
                path.push(name);
                text.clear();
            }
            Ok(Event::Empty(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                if name == "error" {
                    bail!(
                        "{}",
                        attr(&e, "description").unwrap_or_else(|| "indexer error".into())
                    );
                }
                if let Some(item) = item.as_mut() {
                    match name.as_str() {
                        "attr" => {
                            if let (Some(k), Some(v)) = (attr(&e, "name"), attr(&e, "value")) {
                                item.entry(format!("attr:{}", k.to_lowercase()))
                                    .or_insert(v);
                            }
                        }
                        "enclosure" => {
                            if let Some(url) = attr(&e, "url") {
                                item.entry("enclosure".into()).or_insert(url);
                            }
                            if let Some(length) = attr(&e, "length") {
                                item.entry("enclosure_length".into()).or_insert(length);
                            }
                        }
                        _ => {}
                    }
                }
            }
            Ok(Event::Text(e)) => text.push_str(&e.decode().unwrap_or_default()),
            Ok(Event::CData(e)) => text.push_str(&e.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(e)) => {
                let name = e.decode().unwrap_or_default();
                text.push_str(match name.as_ref() {
                    "amp" => "&",
                    "lt" => "<",
                    "gt" => ">",
                    "quot" => "\"",
                    "apos" => "'",
                    _ => "",
                });
            }
            Ok(Event::End(_)) => {
                let name = path.pop().unwrap_or_default();
                if name == "item" {
                    if let Some(fields) = item.take()
                        && let Some(release) = to_release(fields, indexer_id, indexer, kind)
                    {
                        releases.push(release);
                    }
                } else if let Some(item) = item.as_mut()
                    && path.last().map(String::as_str) == Some("item")
                {
                    item.entry(name).or_insert_with(|| text.trim().to_owned());
                }
                text.clear();
            }
            Ok(Event::Eof) => break,
            Err(e) => bail!("unreadable search results: {e}"),
            _ => {}
        }
    }
    Ok(releases)
}

fn to_release(
    fields: BTreeMap<String, String>,
    indexer_id: i64,
    indexer: &str,
    kind: IndexerKind,
) -> Option<Release> {
    let get = |k: &str| fields.get(k).filter(|v| !v.is_empty()).cloned();
    let title = get("title")?;
    let number = |k: &str| get(k).and_then(|v| v.parse::<i64>().ok());
    let magnet = get("attr:magneturl");
    let download = magnet
        .clone()
        .or_else(|| get("link"))
        .or_else(|| get("enclosure"));
    let info_hash = get("attr:infohash").map(|h| h.to_lowercase()).or_else(|| {
        magnet.as_deref().and_then(|m| {
            m.split("xt=urn:btih:")
                .nth(1)
                .map(|rest| rest.split('&').next().unwrap_or("").to_lowercase())
        })
    });
    Some(Release {
        indexer_id,
        indexer: indexer.to_owned(),
        protocol: match kind {
            IndexerKind::Torznab | IndexerKind::Cardigann => "torrent",
            IndexerKind::Newznab => "usenet",
        }
        .into(),
        guid: get("guid")
            .or_else(|| download.clone())
            .unwrap_or_else(|| title.clone()),
        info: release::parse(&title),
        title,
        download,
        info_hash,
        size: number("size")
            .or_else(|| number("attr:size"))
            .or_else(|| number("enclosure_length")),
        seeders: number("attr:seeders"),
        peers: number("attr:peers"),
        published: get("pubdate"),
        priority: 25,
        imdb_id: get("attr:imdbid").map(|id| {
            if id.starts_with("tt") {
                id
            } else {
                format!("tt{id:0>7}")
            }
        }),
        tvdb_id: get("attr:tvdbid"),
    })
}

/// GET `endpoint?params&apikey=…` with the indexer's credentials, and return the body.
/// Errors carry a short reason.
pub async fn fetch(
    client: &reqwest::Client,
    auth: &super::access::Auth,
    solver: Option<&str>,
    params: &[(String, String)],
) -> Result<String> {
    let mut url =
        reqwest::Url::parse(&endpoint(&auth.url)).context("the indexer URL is invalid")?;
    url.query_pairs_mut()
        .extend_pairs(params.iter().map(|(k, v)| (k.as_str(), v.as_str())));
    if let Some(key) = &auth.api_key {
        url.query_pairs_mut().append_pair("apikey", key);
    }
    let fetched = super::access::get(client, Some(auth), solver, url, TIMEOUT).await?;
    let status = fetched.status;
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        bail!("the indexer refused the credentials ({status})");
    }
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(super::budget::RateLimited {
            retry_after: fetched.retry_after,
        }
        .into());
    }
    if !status.is_success() {
        bail!("the indexer answered {status}");
    }
    Ok(String::from_utf8_lossy(&fetched.body).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const CAPS: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<caps><server title="Test"/><searching>
  <search available="yes" supportedParams="q"/>
  <tv-search available="yes" supportedParams="q,season,ep,tvdbid"/>
  <movie-search available="yes" supportedParams="q,imdbid,tmdbid"/>
  <audio-search available="no" supportedParams="q"/>
</searching></caps>"#;

    const FEED: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel><title>Test</title>
<item>
  <title>The.Matrix.1999.1080p.BluRay.x264-GRP</title>
  <guid>https://example/details/1</guid>
  <link>https://example/download/1.torrent?key=a&amp;b=c</link>
  <pubDate>Mon, 01 Jan 2024 00:00:00 +0000</pubDate>
  <size>8589934592</size>
  <enclosure url="https://example/download/1.torrent" length="8589934592" type="application/x-bittorrent"/>
  <torznab:attr name="seeders" value="120"/>
  <torznab:attr name="peers" value="140"/>
  <torznab:attr name="imdbid" value="0133093"/>
  <torznab:attr name="magneturl" value="magnet:?xt=urn:btih:ABCDEF0123&amp;dn=matrix"/>
</item>
<item><title>No link at all</title></item>
</channel></rss>"#;

    #[test]
    fn caps_and_feed() {
        let caps = parse_caps(CAPS).unwrap();
        assert_eq!(caps.movie, ["q", "imdbid", "tmdbid"]);
        assert_eq!(caps.tv, ["q", "season", "ep", "tvdbid"]);
        assert!(parse_caps("<html/>").is_err());
        assert!(
            parse_caps(r#"<error code="100" description="Invalid API Key"/>"#)
                .unwrap_err()
                .to_string()
                .contains("Invalid API Key")
        );

        let releases = parse_feed(FEED, 1, "Test", IndexerKind::Torznab).unwrap();
        assert_eq!(releases.len(), 2);
        let r = &releases[0];
        assert_eq!(
            r.download.as_deref(),
            Some("magnet:?xt=urn:btih:ABCDEF0123&dn=matrix")
        );
        assert_eq!(r.info_hash.as_deref(), Some("abcdef0123"));
        assert_eq!(
            (r.size, r.seeders, r.peers),
            (Some(8_589_934_592), Some(120), Some(140))
        );
        assert_eq!(r.imdb_id.as_deref(), Some("tt0133093"));
        assert_eq!(r.info.resolution.as_deref(), Some("1080p"));
        assert_eq!(r.protocol, "torrent");
        assert_eq!(releases[1].download, None);
    }

    #[test]
    fn placeholder_rows_are_recognized() {
        let mut r = parse_feed(FEED, 1, "Test", IndexerKind::Torznab)
            .unwrap()
            .remove(0);
        assert!(!r.is_placeholder());
        r.info_hash = None;
        r.download = Some(format!(
            "magnet:?xt=urn:btih:{}&dn=No+results+returned",
            "0".repeat(40)
        ));
        assert!(r.is_placeholder());
        r.download = None;
        r.info_hash = Some("0".repeat(40));
        assert!(r.is_placeholder());
        r.info_hash = None;
        assert!(!r.is_placeholder(), "no hash at all isn't a placeholder");
    }

    #[test]
    fn search_parameters_use_ids_when_supported() {
        let caps = parse_caps(CAPS).unwrap();
        let movie = SearchQuery {
            kind: Some("movie".into()),
            imdb: Some("tt0133093".into()),
            q: Some("The Matrix 1999".into()),
            ..Default::default()
        };
        assert_eq!(
            params(&movie, &caps, &[]),
            [
                ("t".into(), "movie".into()),
                ("imdbid".into(), "0133093".into()),
                ("cat".into(), "2000".into())
            ]
        );
        let episode = SearchQuery {
            kind: Some("show".into()),
            tvdb: Some("81189".into()),
            season: Some(1),
            episode: Some(2),
            ..Default::default()
        };
        let p = params(&episode, &caps, &[5040]);
        assert!(
            p.contains(&("tvdbid".into(), "81189".into()))
                && p.contains(&("ep".into(), "2".into()))
                && p.contains(&("cat".into(), "5040".into()))
        );
        // No TV search: the episode goes into the text.
        let plain = Caps {
            search: vec!["q".into()],
            ..Caps::default()
        };
        let episode = SearchQuery {
            kind: Some("show".into()),
            q: Some("Breaking Bad".into()),
            season: Some(1),
            episode: Some(2),
            ..Default::default()
        };
        assert!(
            params(&episode, &plain, &[]).contains(&("q".into(), "Breaking Bad S01E02".into()))
        );
        // Albums: audio search when offered, else text; only audio categories.
        let album = SearchQuery {
            kind: Some("album".into()),
            q: Some("Sia 1000 Forms of Fear".into()),
            artist: Some("Sia".into()),
            album: Some("1000 Forms of Fear".into()),
            ..Default::default()
        };
        assert_eq!(
            params(&album, &caps, &[2000, 5000]),
            [
                ("t".into(), "search".into()),
                ("q".into(), "Sia 1000 Forms of Fear".into()),
                ("cat".into(), "3000".into())
            ]
        );
        let audio = Caps {
            audio: vec!["q".into(), "artist".into(), "album".into()],
            ..Caps::default()
        };
        assert_eq!(
            params(&album, &audio, &[3040, 2000]),
            [
                ("t".into(), "music".into()),
                ("artist".into(), "Sia".into()),
                ("album".into(), "1000 Forms of Fear".into()),
                ("cat".into(), "3040".into())
            ]
        );
        assert_eq!(parse_caps(CAPS).unwrap().audio, Vec::<String>::new());
        assert_eq!(endpoint("http://h:9696/1/"), "http://h:9696/1/api");
        assert_eq!(endpoint("http://h/torznab/api"), "http://h/torznab/api");
    }
}
