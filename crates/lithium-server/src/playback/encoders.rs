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
    /// FFmpeg filter chain that tone-maps HDR (PQ) to SDR; `null` when this FFmpeg has none,
    /// and HDR then plays on SDR screens with washed-out colours.
    pub tonemap: Option<String>,
    /// Whether FFmpeg can draw text subtitles into the picture (the `subtitles` filter, libass).
    pub text_subtitles: bool,
}

/// Best quality; needs FFmpeg built with zimg (`ffmpeg-full` on Homebrew, most Linux builds).
pub const ZSCALE_TONEMAP: &str = "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv";
/// FFmpeg 8+'s own scaler converts PQ to SDR without zimg (Homebrew's standard `ffmpeg`).
pub const SCALE_TONEMAP: &str =
    "scale=out_transfer=bt709:out_primaries=bt709:out_color_matrix=bt709:out_range=tv";

/// Hardware first; then x264 (a GPL FFmpeg someone installed), then OpenH264 (BSD: the software
/// encoder of the FFmpeg Lithium ships).
const H264: [&str; 5] = [
    "h264_videotoolbox",
    "h264_nvenc",
    "h264_qsv",
    "libx264",
    "libopenh264",
];
const HEVC: [&str; 4] = ["hevc_videotoolbox", "hevc_nvenc", "hevc_qsv", "libx265"];

/// Tries a two-frame encode with each candidate and keeps the first that works.
pub async fn detect(ffmpeg: &Path, mode: HardwareAcceleration) -> Encoders {
    Encoders {
        h264: first_working(ffmpeg, &H264, mode)
            .await
            .unwrap_or_else(|| "libx264".into()),
        hevc: first_working(ffmpeg, &HEVC, mode).await,
        tonemap: first_tonemap(ffmpeg).await,
        text_subtitles: has_filter(ffmpeg, "subtitles").await,
    }
}

/// Whether this FFmpeg lists filter `name` (`ffmpeg -filters`: flags, name, pads, description).
async fn has_filter(ffmpeg: &Path, name: &str) -> bool {
    let Ok(out) = tokio::process::Command::new(ffmpeg)
        .args(["-hide_banner", "-filters"])
        .output()
        .await
    else {
        return false;
    };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .any(|line| line.split_whitespace().nth(1) == Some(name))
}

/// Runs a PQ-tagged test pattern through each tone-mapping chain and keeps the first that works.
async fn first_tonemap(ffmpeg: &Path) -> Option<String> {
    for chain in [ZSCALE_TONEMAP, SCALE_TONEMAP] {
        let filter = format!(
            "setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc,format=yuv420p10le,{chain},format=yuv420p"
        );
        if works(ffmpeg, &["-vf", &filter]).await {
            return Some(chain.to_owned());
        }
    }
    None
}

async fn first_working(
    ffmpeg: &Path,
    candidates: &[&str],
    mode: HardwareAcceleration,
) -> Option<String> {
    for candidate in candidates {
        let allowed = mode == HardwareAcceleration::Auto || candidate.starts_with("lib");
        if allowed && works(ffmpeg, &["-c:v", candidate]).await {
            return Some((*candidate).to_owned());
        }
    }
    None
}

/// Whether a two-frame conversion of a test pattern with these output arguments succeeds.
async fn works(ffmpeg: &Path, output: &[&str]) -> bool {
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
        .args(["-frames:v", "2"])
        .args(output)
        .args(["-f", "null", "-"])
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
                hevc: None,
                tonemap: None,
                text_subtitles: false,
            }
        );
    }
}
