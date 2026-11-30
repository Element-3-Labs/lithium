//! FFmpeg arguments for a playback decision. Pure, so every pipeline is unit-tested without FFmpeg.

use std::path::Path;

use super::decide::{AudioPlan, Decision, VideoCodec, VideoPlan};
use super::encoders::Encoders;

/// Segment length in seconds; keyframes are forced on these boundaries when re-encoding.
pub const SEGMENT_SECONDS: u32 = 4;

fn s(value: impl ToString) -> String {
    value.to_string()
}

/// Arguments that write an HLS (fMP4) rendition of `input` from `start` into `out_dir`.
pub fn hls_args(
    input: &Path,
    start: f64,
    decision: &Decision,
    encoders: &Encoders,
    out_dir: &Path,
) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"]
        .map(s)
        .to_vec();
    if start > 0.0 {
        args.extend([s("-ss"), format!("{start:.3}")]);
    }
    args.extend([s("-i"), input.to_string_lossy().into_owned()]);

    if let Some((index, plan)) = &decision.video {
        match plan {
            VideoPlan::Copy { hevc } => {
                args.extend([s("-map"), format!("0:{index}"), s("-c:v"), s("copy")]);
                if *hevc {
                    args.extend([s("-tag:v"), s("hvc1")]);
                }
            }
            VideoPlan::Encode {
                codec,
                height,
                bitrate,
                tonemap,
            } => {
                let mut chain = Vec::new();
                if let Some(height) = height {
                    chain.push(format!("scale=-2:{height}"));
                }
                // Without a working chain HDR still plays, with washed-out colours (logged at startup).
                if let (true, Some(tonemap)) = (*tonemap, &encoders.tonemap) {
                    chain.push(tonemap.clone());
                }
                chain.push(match codec {
                    VideoCodec::H264 => "format=yuv420p".into(),
                    VideoCodec::Hevc10Hdr
                        if encoders.hevc.as_deref() == Some("hevc_videotoolbox") =>
                    {
                        "format=p010le".into()
                    }
                    VideoCodec::Hevc10Hdr => "format=yuv420p10le".into(),
                });
                match decision.burn_subtitle {
                    Some(subtitle) => args.extend([
                        s("-filter_complex"),
                        format!(
                            "[0:{index}][0:{subtitle}]overlay[burned];[burned]{}[v]",
                            chain.join(",")
                        ),
                        s("-map"),
                        s("[v]"),
                    ]),
                    None => {
                        args.extend([s("-map"), format!("0:{index}"), s("-vf"), chain.join(",")])
                    }
                }
                let encoder = match codec {
                    VideoCodec::H264 => encoders.h264.clone(),
                    VideoCodec::Hevc10Hdr => {
                        encoders.hevc.clone().unwrap_or_else(|| "libx265".into())
                    }
                };
                args.extend([
                    s("-c:v"),
                    encoder.clone(),
                    s("-b:v"),
                    s(bitrate),
                    s("-maxrate"),
                    s(bitrate),
                    s("-bufsize"),
                    s(bitrate * 2),
                ]);
                match encoder.as_str() {
                    "libx264" => args.extend(["-preset", "veryfast", "-profile:v", "high"].map(s)),
                    "libx265" => args.extend(
                        [
                            "-preset",
                            "fast",
                            "-x265-params",
                            "hdr10=1:repeat-headers=1:log-level=error",
                        ]
                        .map(s),
                    ),
                    e if e.starts_with("h264_") => args.extend(["-profile:v", "high"].map(s)),
                    e if e.starts_with("hevc_") => args.extend(["-profile:v", "main10"].map(s)),
                    _ => {}
                }
                if *codec == VideoCodec::Hevc10Hdr {
                    args.extend(
                        [
                            "-color_primaries",
                            "bt2020",
                            "-color_trc",
                            "smpte2084",
                            "-colorspace",
                            "bt2020nc",
                            "-tag:v",
                            "hvc1",
                        ]
                        .map(s),
                    );
                }
                args.extend([
                    s("-force_key_frames"),
                    format!("expr:gte(t,n_forced*{SEGMENT_SECONDS})"),
                ]);
            }
        }
    }

    if let Some((index, plan)) = &decision.audio {
        args.extend([s("-map"), format!("0:{index}")]);
        match plan {
            AudioPlan::Copy => args.extend([s("-c:a"), s("copy")]),
            // FLAC in MP4 is still flagged experimental in FFmpeg's muxer.
            AudioPlan::Flac { channels } => args.extend([
                s("-c:a"),
                s("flac"),
                s("-ac"),
                s(channels),
                s("-strict"),
                s("-2"),
            ]),
            AudioPlan::Aac { channels, bitrate } => {
                args.extend([
                    s("-c:a"),
                    s("aac"),
                    s("-b:a"),
                    s(bitrate),
                    s("-ac"),
                    s(channels),
                ]);
            }
        }
    }

    let dir = out_dir.to_string_lossy();
    args.extend(["-sn", "-dn", "-max_muxing_queue_size", "4096", "-f", "hls"].map(s));
    args.extend([s("-hls_time"), s(SEGMENT_SECONDS)]);
    args.extend(
        [
            "-hls_playlist_type",
            "event",
            "-hls_segment_type",
            "fmp4",
            "-hls_fmp4_init_filename",
            "init.mp4",
        ]
        .map(s),
    );
    args.extend([s("-hls_segment_filename"), format!("{dir}/seg%05d.m4s")]);
    args.extend(
        [
            "-hls_flags",
            "independent_segments+temp_file",
            "-master_pl_name",
            "master.m3u8",
        ]
        .map(s),
    );
    args.push(format!("{dir}/index.m3u8"));
    args
}

/// Arguments that print a text subtitle stream as WebVTT, timed from `start`.
pub fn webvtt_args(input: &Path, start: f64, stream: i64) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin"]
        .map(s)
        .to_vec();
    if start > 0.0 {
        args.extend([s("-ss"), format!("{start:.3}")]);
    }
    args.extend([
        s("-i"),
        input.to_string_lossy().into_owned(),
        s("-map"),
        format!("0:{stream}"),
        s("-f"),
        s("webvtt"),
        s("-"),
    ]);
    args
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::playback::decide::Method;
    use crate::playback::encoders::{SCALE_TONEMAP, ZSCALE_TONEMAP};

    fn encoders() -> Encoders {
        Encoders {
            h264: "h264_videotoolbox".into(),
            hevc: Some("hevc_videotoolbox".into()),
            tonemap: Some(ZSCALE_TONEMAP.into()),
        }
    }

    fn joined(decision: &Decision, start: f64) -> String {
        hls_args(
            Path::new("/m/movie.mkv"),
            start,
            decision,
            &encoders(),
            Path::new("/t/abc"),
        )
        .join(" ")
    }

    #[test]
    fn remux_copies_video_and_converts_audio_to_flac() {
        let decision = Decision {
            method: Method::Remux,
            video: Some((0, VideoPlan::Copy { hevc: true })),
            audio: Some((1, AudioPlan::Flac { channels: 6 })),
            burn_subtitle: None,
            reasons: vec![],
        };
        let args = joined(&decision, 600.0);
        assert!(args.contains("-ss 600.000 -i /m/movie.mkv"), "{args}");
        assert!(args.contains("-map 0:0 -c:v copy -tag:v hvc1"), "{args}");
        assert!(
            args.contains("-map 0:1 -c:a flac -ac 6 -strict -2"),
            "{args}"
        );
        assert!(
            args.contains("-hls_segment_type fmp4") && args.ends_with("/t/abc/index.m3u8"),
            "{args}"
        );
    }

    #[test]
    fn transcode_scales_tonemaps_and_forces_keyframes() {
        let decision = Decision {
            method: Method::Transcode,
            video: Some((
                0,
                VideoPlan::Encode {
                    codec: VideoCodec::H264,
                    height: Some(1080),
                    bitrate: 8_000_000,
                    tonemap: true,
                },
            )),
            audio: Some((
                1,
                AudioPlan::Aac {
                    channels: 2,
                    bitrate: 192_000,
                },
            )),
            burn_subtitle: None,
            reasons: vec![],
        };
        let args = joined(&decision, 0.0);
        assert!(!args.contains("-ss"), "no seek at the start: {args}");
        assert!(args.contains("-vf scale=-2:1080,zscale=t=linear"), "{args}");
        assert!(
            args.contains("format=yuv420p -c:v h264_videotoolbox -b:v 8000000"),
            "{args}"
        );
        assert!(
            args.contains("-force_key_frames expr:gte(t,n_forced*4)"),
            "{args}"
        );
        assert!(args.contains("-c:a aac -b:a 192000 -ac 2"), "{args}");
    }

    fn tonemapped_with(tonemap: Option<&str>) -> String {
        let decision = Decision {
            method: Method::Transcode,
            video: Some((
                0,
                VideoPlan::Encode {
                    codec: VideoCodec::H264,
                    height: None,
                    bitrate: 8_000_000,
                    tonemap: true,
                },
            )),
            audio: None,
            burn_subtitle: None,
            reasons: vec![],
        };
        let encoders = Encoders {
            tonemap: tonemap.map(Into::into),
            ..encoders()
        };
        hls_args(
            Path::new("/m/movie.mkv"),
            0.0,
            &decision,
            &encoders,
            Path::new("/t/abc"),
        )
        .join(" ")
    }

    #[test]
    fn tonemaps_with_the_scaler_when_zscale_is_missing() {
        let args = tonemapped_with(Some(SCALE_TONEMAP));
        assert!(
            args.contains(&format!("-vf {SCALE_TONEMAP},format=yuv420p")),
            "{args}"
        );
        assert!(!args.contains("zscale"), "{args}");
    }

    #[test]
    fn plays_without_tonemapping_when_ffmpeg_has_none() {
        let args = tonemapped_with(None);
        assert!(args.contains("-vf format=yuv420p "), "{args}");
    }

    #[test]
    fn hdr_reencode_keeps_hdr10_and_burns_subtitles() {
        let decision = Decision {
            method: Method::Transcode,
            video: Some((
                0,
                VideoPlan::Encode {
                    codec: VideoCodec::Hevc10Hdr,
                    height: None,
                    bitrate: 40_000_000,
                    tonemap: false,
                },
            )),
            audio: None,
            burn_subtitle: Some(4),
            reasons: vec![],
        };
        let args = joined(&decision, 0.0);
        assert!(
            args.contains(
                "-filter_complex [0:0][0:4]overlay[burned];[burned]format=p010le[v] -map [v]"
            ),
            "{args}"
        );
        assert!(
            args.contains("-c:v hevc_videotoolbox") && args.contains("-profile:v main10"),
            "{args}"
        );
        assert!(
            args.contains("-color_trc smpte2084") && args.contains("-tag:v hvc1"),
            "{args}"
        );
    }

    #[test]
    fn webvtt_is_timed_from_the_session_start() {
        let args = webvtt_args(Path::new("/m/a.mkv"), 90.5, 3).join(" ");
        assert_eq!(
            args,
            "-hide_banner -loglevel error -nostdin -ss 90.500 -i /m/a.mkv -map 0:3 -f webvtt -"
        );
    }
}
