//! A song's lyrics, read from its file when asked: a `.lrc` or `.txt` beside it with the same
//! name, else its embedded lyrics tag. LRC timestamps make synced lines; other text is plain.

use std::io::Read;
use std::path::Path;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// One synced line: when it starts, and its words (empty for an instrumental pause).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Line {
    pub at_ms: i64,
    pub text: String,
}

/// A song's lyrics: synced lines when the source has timestamps, and the words as plain text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Lyrics {
    pub synced: Option<Vec<Line>>,
    pub plain: Option<String>,
}

/// A lyrics file larger than this isn't lyrics.
const MAX_BYTES: u64 = 512 << 10;

/// The lyrics of the song at `track`, if it has any.
pub fn read(fs: &crate::share::Blocking, track: &Path) -> Option<Lyrics> {
    for ext in ["lrc", "txt"] {
        let Ok(file) = fs.open(&track.with_extension(ext)) else {
            continue;
        };
        let mut text = String::new();
        // Not UTF-8 (or unreadable): the next source.
        if file.take(MAX_BYTES).read_to_string(&mut text).is_ok()
            && let Some(lyrics) = parse(&text)
        {
            return Some(lyrics);
        }
    }
    embedded(fs, track).as_deref().and_then(parse)
}

/// Where the server keeps a song's downloaded lyrics when they don't go beside it.
pub fn kept(images_dir: &Path, item_id: i64) -> std::path::PathBuf {
    crate::metadata::images::item_dir(images_dir, item_id).join("lyrics.lrc")
}

/// What LRCLIB is given to find a song.
pub struct Song {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub seconds: Option<f64>,
}

/// One LRCLIB record (`/get` answers one, `/search` a list).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
    #[serde(default)]
    instrumental: bool,
    duration: Option<f64>,
}

impl Record {
    /// Its words, synced first; none for an instrumental or a blank record.
    fn words(self) -> Option<String> {
        if self.instrumental {
            return None;
        }
        [self.synced_lyrics, self.plain_lyrics]
            .into_iter()
            .flatten()
            .find(|text| !text.trim().is_empty())
    }
}

/// A search result further than this from the song's length is another recording.
const LENGTH_SLACK: f64 = 3.0;

/// The best search result: within [`LENGTH_SLACK`] of the song's length (any, without one),
/// synced lyrics before plain ones.
fn best(records: Vec<Record>, seconds: Option<f64>) -> Option<String> {
    let close = |r: &Record| match (seconds, r.duration) {
        (Some(ours), Some(theirs)) => (ours - theirs).abs() <= LENGTH_SLACK,
        (Some(_), None) => false,
        (None, _) => true,
    };
    let (synced, plain): (Vec<_>, Vec<_>) = records
        .into_iter()
        .filter(|r| close(r) && !r.instrumental)
        .partition(|r| {
            r.synced_lyrics
                .as_deref()
                .is_some_and(|t| !t.trim().is_empty())
        });
    synced.into_iter().chain(plain).find_map(Record::words)
}

/// The song's lyrics on LRCLIB, as LRC or plain text: the exact match (`/get`, which needs the
/// album and length), else the best search result. `None` when it has none.
pub async fn lrclib(http: &crate::metadata::Http, song: &Song) -> anyhow::Result<Option<String>> {
    let base = &http.urls.lrclib_api;
    let artist = song.artist.as_deref().unwrap_or_default();
    if let (Some(album), Some(seconds)) = (&song.album, song.seconds) {
        let request = http.client.get(format!("{base}/get")).query(&[
            ("track_name", song.title.as_str()),
            ("artist_name", artist),
            ("album_name", album),
            ("duration", &(seconds.round() as i64).to_string()),
        ]);
        if let Some(words) = http.json::<Record>(request).await?.and_then(Record::words) {
            return Ok(Some(words));
        }
    }
    let mut query = vec![("track_name", song.title.as_str())];
    if !artist.is_empty() {
        query.push(("artist_name", artist));
    }
    let request = http.client.get(format!("{base}/search")).query(&query);
    Ok(http
        .json::<Vec<Record>>(request)
        .await?
        .and_then(|records| best(records, song.seconds)))
}

fn embedded(fs: &crate::share::Blocking, track: &Path) -> Option<String> {
    use lofty::prelude::{ItemKey, TaggedFileExt};
    let file = lofty::probe::Probe::new(std::io::BufReader::new(fs.open(track).ok()?))
        .guess_file_type()
        .ok()?
        .read()
        .ok()?;
    let tag = file.primary_tag().or_else(|| file.first_tag())?;
    tag.get_string(ItemKey::Lyrics)
        .or_else(|| tag.get_string(ItemKey::UnsyncLyrics))
        .map(str::to_owned)
}

/// Lyrics from text: LRC lines (`[01:02.50]words`, several stamps on a line allowed, `[ar:…]`
/// tags skipped) become synced lines in time order; text without stamps is plain. Blank: none.
pub fn parse(text: &str) -> Option<Lyrics> {
    let mut synced = Vec::new();
    let mut plain = Vec::new();
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut stamps = Vec::new();
        let mut tag = false;
        while let Some(after) = rest.strip_prefix('[') {
            let Some(end) = after.find(']') else { break };
            match stamp(&after[..end]) {
                Some(ms) => stamps.push(ms),
                // `[ar:Artist]`, `[offset:…]`: about the file, not words.
                None if stamps.is_empty() => {
                    tag = true;
                    break;
                }
                None => break,
            }
            rest = after[end + 1..].trim_start();
        }
        if tag {
            continue;
        }
        if stamps.is_empty() {
            plain.push(rest);
        } else {
            synced.extend(stamps.into_iter().map(|at_ms| Line {
                at_ms,
                text: rest.to_owned(),
            }));
        }
    }
    if !synced.is_empty() {
        synced.sort_by_key(|line| line.at_ms);
        let words = synced
            .iter()
            .map(|line| line.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        return Some(Lyrics {
            synced: Some(synced),
            plain: Some(words.trim().to_owned()),
        });
    }
    let words = plain.join("\n").trim().to_owned();
    (!words.is_empty()).then_some(Lyrics {
        synced: None,
        plain: Some(words),
    })
}

/// `mm:ss`, `mm:ss.xx` or `mm:ss.xxx` (also `mm:ss:xx`) in milliseconds.
fn stamp(text: &str) -> Option<i64> {
    let (minutes, rest) = text.split_once(':')?;
    let minutes: i64 = minutes.trim().parse().ok()?;
    let (seconds, fraction) = rest.split_once(['.', ':']).unwrap_or((rest, ""));
    let seconds: i64 = seconds.trim().parse().ok()?;
    if minutes < 0 || !(0..60).contains(&seconds) {
        return None;
    }
    let digits = &fraction[..fraction.len().min(3)];
    let millis = if digits.is_empty() {
        0
    } else if digits.bytes().all(|b| b.is_ascii_digit()) {
        digits.parse::<i64>().ok()? * 10_i64.pow(3 - digits.len() as u32)
    } else {
        return None;
    };
    Some(minutes * 60_000 + seconds * 1000 + millis)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(at_ms: i64, text: &str) -> Line {
        Line {
            at_ms,
            text: text.into(),
        }
    }

    #[test]
    fn synced_lines_in_time_order() {
        let text = "[ar:Aurora Lines]\n[ti:Song]\n[00:12.50]First line\n[00:05]Opening\n[01:02.345][02:00.1]Chorus\n[00:20.00]\n";
        let lyrics = parse(text).unwrap();
        assert_eq!(
            lyrics.synced.unwrap(),
            vec![
                line(5_000, "Opening"),
                line(12_500, "First line"),
                line(20_000, ""),
                line(62_345, "Chorus"),
                line(120_100, "Chorus")
            ]
        );
        assert_eq!(
            lyrics.plain.unwrap(),
            "Opening\nFirst line\n\nChorus\nChorus"
        );
    }

    #[test]
    fn plain_text_and_blank() {
        let lyrics = parse("\n  Just words\nand more  \n\n").unwrap();
        assert_eq!(lyrics.synced, None);
        assert_eq!(lyrics.plain.unwrap(), "Just words\nand more");
        assert_eq!(parse("  \n\n"), None);
        assert_eq!(parse("[ar:Only tags]\n[length:3:20]"), None);
    }

    #[test]
    fn best_search_result() {
        let record = |synced: Option<&str>, plain: Option<&str>, duration, instrumental| Record {
            synced_lyrics: synced.map(Into::into),
            plain_lyrics: plain.map(Into::into),
            instrumental,
            duration: Some(duration),
        };
        let records = || {
            vec![
                record(None, Some("plain near"), 181.0, false),
                record(Some("[00:01]far"), None, 240.0, false),
                record(None, None, 180.0, true),
                record(Some("[00:01]near"), Some("p"), 182.5, false),
            ]
        };
        // Synced within 3 s wins over plain; a far one and an instrumental never count.
        assert_eq!(best(records(), Some(180.0)).as_deref(), Some("[00:01]near"));
        assert_eq!(best(records(), Some(300.0)), None);
        assert_eq!(best(records(), None).as_deref(), Some("[00:01]far"));
        assert_eq!(
            best(
                vec![record(Some(" "), Some("words"), 180.0, false)],
                Some(180.0)
            )
            .as_deref(),
            Some("words")
        );
    }

    #[test]
    fn stamps() {
        assert_eq!(stamp("01:02"), Some(62_000));
        assert_eq!(stamp("01:02.5"), Some(62_500));
        assert_eq!(stamp("01:02:50"), Some(62_500));
        assert_eq!(stamp("ar:Name"), None);
        assert_eq!(stamp("00:75.00"), None);
        assert_eq!(stamp("00:01.x"), None);
    }
}
