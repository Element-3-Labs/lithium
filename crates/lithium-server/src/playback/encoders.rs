//! Finds the best working video encoders on this machine.

use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use utoipa::ToSchema;

use crate::config::HardwareAcceleration;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct Encoders {
    /// H.264 encoder, e.g. `h264_videotoolbox` or `libx264`.
    pub h264: String,
    /// HEVC encoder for HDR10 re-encodes; `null` when none works (HDR is then tone-mapped to H.264).
    pub hevc: Option<String>,
}

const H264: [&str; 4] = ["h264_videotoolbox", "h264_nvenc", "h264_qsv", "libx264"];
const HEVC: [&str; 4] = ["hevc_videotoolbox", "hevc_nvenc", "hevc_qsv", "libx265"];

/// Tries a two-frame encode with each candidate and keeps the first that works.
pub async fn detect(ffmpeg: &Path, mode: HardwareAcceleration) -> Encoders {
    Encoders {
        h264: first_working(ffmpeg, &H264, mode)
            .await
            .unwrap_or_else(|| "libx264".into()),
        hevc: first_working(ffmpeg, &HEVC, mode).await,
    }
}

async fn first_working(
    ffmpeg: &Path,
    candidates: &[&str],
    mode: HardwareAcceleration,
) -> Option<String> {
    for candidate in candidates {
        let allowed = mode == HardwareAcceleration::Auto || candidate.starts_with("lib");
        if allowed && works(ffmpeg, candidate).await {
            return Some((*candidate).to_owned());
        }
    }
    None
}

async fn works(ffmpeg: &Path, encoder: &str) -> bool {
    let run = tokio::process::Command::new(ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=320x240:rate=10:duration=0.3",
        ])
        .args(["-frames:v", "2", "-c:v", encoder, "-f", "null", "-"])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .status();
    matches!(tokio::time::timeout(Duration::from_secs(15), run).await, Ok(Ok(status)) if status.success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn software_mode_never_picks_hardware() {
        let encoders = detect(Path::new("ffmpeg"), HardwareAcceleration::None).await;
        assert!(encoders.h264.starts_with("lib"), "{encoders:?}");
        assert!(
            encoders
                .hevc
                .as_deref()
                .is_none_or(|e| e.starts_with("lib")),
            "{encoders:?}"
        );
    }

    #[tokio::test]
    async fn missing_ffmpeg_falls_back_to_software_names() {
        let encoders = detect(Path::new("/nonexistent/ffmpeg"), HardwareAcceleration::Auto).await;
        assert_eq!(
            encoders,
            Encoders {
                h264: "libx264".into(),
                hevc: None
            }
        );
    }
}
