//! Web radio: the station directory (Radio Browser, or any server with its API) and checking a
//! station's stream before it is kept. Stations play straight from their URL; the server never
//! relays them. Radios of music picked by rules are in [`mix`].

pub mod mix;

use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::metadata::Http;

/// The most results one directory search returns.
const SEARCH_LIMIT: &str = "50";
/// The largest playlist file read, and the largest logo kept, in bytes.
const MAX_PLAYLIST: usize = 64 << 10;
const MAX_LOGO: usize = 2 << 20;

/// A station as the directory describes it.
#[derive(Debug, Clone, Serialize, ToSchema, PartialEq)]
pub struct DirectoryStation {
    /// The directory's id for it (Radio Browser's `stationuuid`).
    pub directory_id: String,
    pub name: String,
    /// The stream URL (playlists already resolved by the directory).
    pub url: String,
    pub homepage: Option<String>,
    pub logo_url: Option<String>,
    pub country: Option<String>,
    pub genres: Vec<String>,
    /// `MP3`, `AAC`, `OGG`…; null when unknown.
    pub codec: Option<String>,
    /// In kbit/s; null when unknown.
    pub bitrate: Option<i64>,
}

/// Radio Browser's station record (the fields used).
#[derive(Deserialize)]
struct Record {
    stationuuid: String,
    name: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    url_resolved: String,
    #[serde(default)]
    homepage: String,
    #[serde(default)]
    favicon: String,
    #[serde(default)]
    tags: String,
    #[serde(default)]
    country: String,
    #[serde(default)]
    codec: String,
    #[serde(default)]
    bitrate: i64,
}

fn some(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

impl Record {
    fn station(self) -> Option<DirectoryStation> {
        let url = some(&self.url_resolved).or_else(|| some(&self.url))?;
        Some(DirectoryStation {
            directory_id: self.stationuuid,
            name: some(&self.name)?,
            url,
            homepage: some(&self.homepage),
            logo_url: some(&self.favicon),
            country: some(&self.country),
            genres: self.tags.split(',').filter_map(some).take(8).collect(),
            codec: some(&self.codec).filter(|c| c != "UNKNOWN"),
            bitrate: (self.bitrate > 0).then_some(self.bitrate),
        })
    }
}

/// Up to 50 working stations matching the name, country code and genre, most listened first.
pub async fn search(
    http: &Http,
    name: &str,
    country: Option<&str>,
    tag: Option<&str>,
) -> Result<Vec<DirectoryStation>> {
    let mut query = vec![
        ("name", name),
        ("hidebroken", "true"),
        ("order", "clickcount"),
        ("reverse", "true"),
        ("limit", SEARCH_LIMIT),
    ];
    if let Some(country) = country {
        query.push(("countrycode", country));
    }
    if let Some(tag) = tag {
        query.push(("tag", tag));
    }
    let request = http
        .client
        .get(format!("{}/json/stations/search", http.urls.radio_browser))
        .query(&query);
    let records: Vec<Record> = http.json(request).await?.unwrap_or_default();
    Ok(records.into_iter().filter_map(Record::station).collect())
}

/// One station of the directory by its id; `None` when the directory doesn't know it.
pub async fn station(http: &Http, directory_id: &str) -> Result<Option<DirectoryStation>> {
    let request = http
        .client
        .get(format!("{}/json/stations/byuuid", http.urls.radio_browser))
        .query(&[("uuids", directory_id)]);
    let records: Vec<Record> = http.json(request).await?.unwrap_or_default();
    Ok(records.into_iter().find_map(Record::station))
}

/// Whether `url` is an http(s) URL.
pub fn web_url(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
}

/// The stream a station URL plays: the URL itself when it answers with a stream (audio, or an
/// HLS playlist), else the first stream of the `.pls`/`.m3u` playlist it points at.
pub async fn resolve(http: &Http, url: &str) -> Result<String> {
    let mut url = url.to_owned();
    // A playlist naming a playlist is followed once.
    for _ in 0..2 {
        if !web_url(&url) {
            bail!("not an http(s) URL");
        }
        let response = http
            .client
            .get(&url)
            .header("Icy-MetaData", "0")
            .send()
            .await?
            .error_for_status()?;
        let kind = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let path = response.url().path().to_ascii_lowercase();
        let listed = kind.contains("scpls")
            || kind.contains("mpegurl")
            || path.ends_with(".pls")
            || path.ends_with(".m3u")
            || path.ends_with(".m3u8");
        if !listed {
            if kind.starts_with("text/html") {
                bail!("a web page, not a stream");
            }
            return Ok(url);
        }
        let body = read_capped(response, MAX_PLAYLIST).await?;
        let text = String::from_utf8_lossy(&body);
        if hls(&text) {
            return Ok(url);
        }
        url = first_stream(&text).context("an empty playlist")?;
    }
    bail!("playlists nested too deep")
}

/// An HLS playlist (played as is), not a list of streams.
fn hls(text: &str) -> bool {
    text.lines().any(|l| l.trim_start().starts_with("#EXT-X-"))
}

/// The first stream of a `.pls` (`File1=…`) or `.m3u` (one URL per line) playlist.
fn first_stream(text: &str) -> Option<String> {
    text.lines().find_map(|line| {
        let line = line.trim();
        let url = match line.split_once('=') {
            Some((key, value)) if key.to_ascii_lowercase().starts_with("file") => value.trim(),
            _ => line,
        };
        web_url(url).then(|| url.to_owned())
    })
}

/// The station's logo, when it is an image of at most 2 MB.
pub async fn logo(http: &Http, url: &str) -> Option<(Vec<u8>, String)> {
    if !web_url(url) {
        return None;
    }
    let response = http
        .client
        .get(url)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    let kind = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)?
        .to_str()
        .ok()?
        .to_ascii_lowercase();
    let ext = match kind.split(';').next()?.trim() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => return None,
    };
    let bytes = read_capped(response, MAX_LOGO).await.ok()?;
    Some((bytes, ext.into()))
}

/// The response body, failing past `max` bytes.
async fn read_capped(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        body.extend_from_slice(&chunk);
        if body.len() > max {
            bail!("more than {max} bytes");
        }
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playlists_give_their_first_stream() {
        let pls = "[playlist]\nNumberOfEntries=2\nFile1=https://a.example/live\nTitle1=A\nFile2=http://b.example/x\n";
        assert_eq!(first_stream(pls).as_deref(), Some("https://a.example/live"));
        let m3u = "#EXTM3U\n#EXTINF:-1,Jazz\n\nhttp://c.example:8000/jazz.mp3\n";
        assert_eq!(
            first_stream(m3u).as_deref(),
            Some("http://c.example:8000/jazz.mp3")
        );
        assert_eq!(first_stream("#EXTM3U\nnot a url\nftp://x/y\n"), None);
        assert!(hls(
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=128000\nlow.m3u8\n"
        ));
        assert!(!hls(m3u));
    }

    #[test]
    fn directory_records_become_stations() {
        let record: Record = serde_json::from_str(
            r#"{"stationuuid":"u1","name":" Jazz FM ","url":"http://x/pls","url_resolved":"https://x/live",
                "homepage":"","favicon":"https://x/logo.png","tags":"jazz, smooth jazz,,","country":"France",
                "codec":"UNKNOWN","bitrate":0}"#,
        )
        .unwrap();
        let station = record.station().unwrap();
        assert_eq!(station.name, "Jazz FM");
        assert_eq!(station.url, "https://x/live");
        assert_eq!(station.homepage, None);
        assert_eq!(station.genres, ["jazz", "smooth jazz"]);
        assert_eq!((station.codec, station.bitrate), (None, None));
        assert!(!web_url("javascript:alert(1)") && web_url("http://x:8000/s"));
    }
}
