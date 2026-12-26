//! Media information from ffprobe, normalized to what clients need to choose a playback method.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

const PROBE_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct MediaInfo {
    /// Container, from the file extension: `mkv`, `mp4`, `webm`, `avi`, `mp3`, `flac`, …
    pub container: String,
    /// Duration in seconds.
    pub duration: Option<f64>,
    /// Overall bitrate in bits per second.
    pub bitrate: Option<i64>,
    pub video: Vec<VideoStream>,
    pub audio: Vec<AudioStream>,
    pub subtitles: Vec<SubtitleStream>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct VideoStream {
    pub index: i64,
    pub codec: String,
    pub profile: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub frame_rate: Option<f64>,
    pub bit_depth: Option<i64>,
    /// `HDR10`, `HLG` or `Dolby Vision`; `null` for SDR.
    pub hdr: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct AudioStream {
    pub index: i64,
    pub codec: String,
    /// e.g. `Dolby TrueHD + Dolby Atmos`; absent from media info read before it existed.
    #[serde(default)]
    pub profile: Option<String>,
    pub channels: Option<i64>,
    pub sample_rate: Option<i64>,
    pub language: Option<String>,
    pub title: Option<String>,
    pub default: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct SubtitleStream {
    pub index: i64,
    pub codec: String,
    pub language: Option<String>,
    pub title: Option<String>,
    pub default: bool,
    pub forced: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum ProbeError {
    #[error("ffprobe is not installed or not executable ({0})")]
    NotInstalled(String),
    #[error("not a readable media file: {0}")]
    NotMedia(String),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

/// Runs ffprobe on `file`.
pub async fn probe(ffprobe: &Path, file: &Path) -> Result<MediaInfo, ProbeError> {
    let child = tokio::process::Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(file)
        .kill_on_drop(true)
        .output();
    let output = match tokio::time::timeout(PROBE_TIMEOUT, child).await {
        Err(_) => return Err(ProbeError::NotMedia("ffprobe timed out".into())),
        Ok(Err(e))
            if matches!(
                e.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::PermissionDenied
            ) =>
        {
            return Err(ProbeError::NotInstalled(ffprobe.display().to_string()));
        }
        Ok(result) => result.map_err(anyhow::Error::from)?,
    };
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(ProbeError::NotMedia(
            stderr.lines().next().unwrap_or("ffprobe failed").to_owned(),
        ));
    }
    let raw: Value = serde_json::from_slice(&output.stdout).map_err(anyhow::Error::from)?;
    normalize(&raw, file).ok_or_else(|| ProbeError::NotMedia("no audio or video streams".into()))
}

/// Converts ffprobe JSON to [`MediaInfo`]; `None` when there is nothing playable.
pub fn normalize(raw: &Value, file: &Path) -> Option<MediaInfo> {
    let format = &raw["format"];
    let mut info = MediaInfo {
        container: container(file),
        duration: number(&format["duration"]),
        bitrate: number(&format["bit_rate"]).map(|b| b as i64),
        video: Vec::new(),
        audio: Vec::new(),
        subtitles: Vec::new(),
    };
    for stream in raw["streams"].as_array().into_iter().flatten() {
        let index = stream["index"].as_i64().unwrap_or_default();
        let codec = stream["codec_name"]
            .as_str()
            .unwrap_or("unknown")
            .to_owned();
        let tag = |name: &str| stream["tags"][name].as_str().map(str::to_owned);
        let flag = |name: &str| stream["disposition"][name].as_i64() == Some(1);
        match stream["codec_type"].as_str() {
            Some("video") if !flag("attached_pic") => info.video.push(VideoStream {
                index,
                codec,
                profile: stream["profile"].as_str().map(str::to_owned),
                width: stream["width"].as_i64(),
                height: stream["height"].as_i64(),
                frame_rate: stream["avg_frame_rate"].as_str().and_then(ratio),
                bit_depth: number(&stream["bits_per_raw_sample"]).map(|b| b as i64),
                hdr: hdr(stream),
            }),
            Some("audio") => info.audio.push(AudioStream {
                index,
                codec,
                profile: stream["profile"].as_str().map(str::to_owned),
                channels: stream["channels"].as_i64(),
                sample_rate: number(&stream["sample_rate"]).map(|r| r as i64),
                language: tag("language"),
                title: tag("title"),
                default: flag("default"),
            }),
            Some("subtitle") => info.subtitles.push(SubtitleStream {
                index,
                codec,
                language: tag("language"),
                title: tag("title"),
                default: flag("default"),
                forced: flag("forced"),
            }),
            _ => {}
        }
    }
    (!info.video.is_empty() || !info.audio.is_empty()).then_some(info)
}

pub(crate) fn container(file: &Path) -> String {
    let ext = file
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match ext.as_str() {
        "m4v" => "mp4".into(),
        "mpeg" => "mpg".into(),
        _ => ext,
    }
}

/// ffprobe numbers are often strings ("5.120000").
fn number(value: &Value) -> Option<f64> {
    value.as_f64().or_else(|| value.as_str()?.parse().ok())
}

/// "24000/1001" → 23.976…
fn ratio(text: &str) -> Option<f64> {
    let (n, d) = text.split_once('/')?;
    let (n, d): (f64, f64) = (n.parse().ok()?, d.parse().ok()?);
    (d > 0.0 && n > 0.0).then_some(n / d)
}

fn hdr(stream: &Value) -> Option<String> {
    let dolby_vision = stream["side_data_list"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|s| {
            s["side_data_type"]
                .as_str()
                .is_some_and(|t| t.contains("DOVI"))
        });
    if dolby_vision {
        return Some("Dolby Vision".into());
    }
    match stream["color_transfer"].as_str() {
        Some("smpte2084") => Some("HDR10".into()),
        Some("arib-std-b67") => Some("HLG".into()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample() -> Value {
        json!({
            "format": { "duration": "5.120000", "bit_rate": "4000000" },
            "streams": [
                { "index": 0, "codec_type": "video", "codec_name": "hevc", "profile": "Main 10", "width": 3840,
                  "height": 2160, "avg_frame_rate": "24000/1001", "bits_per_raw_sample": "10",
                  "color_transfer": "smpte2084", "disposition": { "default": 1 } },
                { "index": 1, "codec_type": "audio", "codec_name": "eac3", "channels": 6, "sample_rate": "48000",
                  "tags": { "language": "eng", "title": "Surround" }, "disposition": { "default": 1 } },
                { "index": 2, "codec_type": "subtitle", "codec_name": "subrip",
                  "tags": { "language": "fre" }, "disposition": { "default": 0, "forced": 1 } },
                { "index": 3, "codec_type": "video", "codec_name": "mjpeg", "disposition": { "attached_pic": 1 } },
                { "index": 4, "codec_type": "attachment", "codec_name": "ttf" }
            ]
        })
    }

    #[test]
    fn normalizes_streams() {
        let info = normalize(&sample(), Path::new("/m/Movie.MKV")).unwrap();
        assert_eq!(info.container, "mkv");
        assert_eq!(info.duration, Some(5.12));
        assert_eq!(info.bitrate, Some(4_000_000));
        assert_eq!(info.video.len(), 1, "cover art is not a video stream");
        let video = &info.video[0];
        assert_eq!(
            (video.codec.as_str(), video.width, video.height),
            ("hevc", Some(3840), Some(2160))
        );
        assert_eq!(video.bit_depth, Some(10));
        assert_eq!(video.hdr.as_deref(), Some("HDR10"));
        assert!((video.frame_rate.unwrap() - 23.976).abs() < 0.001);
        assert_eq!(info.audio[0].language.as_deref(), Some("eng"));
        assert_eq!(info.audio[0].channels, Some(6));
        assert!(info.audio[0].default);
        assert!(info.subtitles[0].forced && !info.subtitles[0].default);
    }

    #[test]
    fn detects_hlg_and_dolby_vision() {
        assert_eq!(
            hdr(&json!({ "color_transfer": "arib-std-b67" })).as_deref(),
            Some("HLG")
        );
        let dv = json!({ "color_transfer": "smpte2084",
            "side_data_list": [{ "side_data_type": "DOVI configuration record" }] });
        assert_eq!(hdr(&dv).as_deref(), Some("Dolby Vision"));
        assert_eq!(hdr(&json!({ "color_transfer": "bt709" })), None);
    }

    #[test]
    fn nothing_playable_is_none() {
        let raw = json!({ "format": {}, "streams": [{ "index": 0, "codec_type": "subtitle", "codec_name": "ass" }] });
        assert_eq!(normalize(&raw, Path::new("a.mkv")), None);
    }

    #[tokio::test]
    async fn missing_program_is_reported() {
        let result = probe(Path::new("/nonexistent/ffprobe"), Path::new("a.mkv")).await;
        assert!(matches!(result, Err(ProbeError::NotInstalled(_))));
    }
}
