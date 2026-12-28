//! FFmpeg arguments for a playback decision. Pure, so every pipeline is unit-tested without FFmpeg.

use std::path::Path;

use super::decide::{AudioPlan, Curve, Decision, EQUALIZER_BANDS, VideoCodec, VideoPlan};
use super::encoders::Encoders;

/// Segment length in seconds; keyframes are forced on these boundaries when re-encoding.
pub const SEGMENT_SECONDS: u32 = 4;

fn s(value: impl ToString) -> String {
    value.to_string()
}

/// A progressive session's output: FFmpeg's muxer, the file name it's served as, its type.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Format {
    pub muxer: &'static str,
    pub name: &'static str,
    pub mime: &'static str,
}

/// MPEG-TS for video; music converted to FLAC or MP3 is a plain FLAC or MP3 stream.
pub fn progressive_format(decision: &Decision) -> Format {
    match (&decision.video, &decision.audio) {
        (None, Some((_, AudioPlan::Flac { .. }))) => Format {
            muxer: "flac",
            name: "stream.flac",
            mime: "audio/flac",
        },
        (None, Some((_, AudioPlan::Mp3 { .. }))) => Format {
            muxer: "mp3",
            name: "stream.mp3",
            mime: "audio/mpeg",
        },
        _ => Format {
            muxer: "mpegts",
            name: "stream.ts",
            mime: "video/mp2t",
        },
    }
}

/// FFmpeg's arguments for a progressive session: one stream on stdout (see [`progressive_format`]).
pub fn ts_args(input: &Path, start: f64, decision: &Decision, encoders: &Encoders) -> Vec<String> {
    let mut args = stream_args(input, start, decision, encoders, true);
    args.extend(["-sn", "-dn", "-max_muxing_queue_size", "4096", "-f"].map(s));
    args.push(s(progressive_format(decision).muxer));
    args.extend(["-muxdelay", "0", "pipe:1"].map(s));
    args
}

/// Arguments that write a whole MP4 copy of `input` to `out` (a copy kept offline on a device),
/// moov first so it plays as it downloads; progress goes to stdout (`out_time_us=`).
/// `extra_audio`: more audio tracks kept after the decision's (other languages), the first one
/// staying the default.
pub fn mp4_args(
    input: &Path,
    decision: &Decision,
    extra_audio: &[(i64, AudioPlan)],
    encoders: &Encoders,
    out: &Path,
) -> Vec<String> {
    let mut args = stream_args(input, 0.0, decision, encoders, false);
    for (n, (index, plan)) in extra_audio.iter().enumerate() {
        args.extend(audio_args(n + 1, *index, plan, true, None));
        args.extend([format!("-disposition:a:{}", n + 1), s("0")]);
    }
    if decision.audio.is_some() && !extra_audio.is_empty() {
        args.extend([s("-disposition:a:0"), s("default")]);
    }
    args.extend(
        [
            "-sn",
            "-dn",
            "-max_muxing_queue_size",
            "4096",
            "-movflags",
            "+faststart",
            "-progress",
            "pipe:1",
            "-nostats",
            "-f",
            "mp4",
        ]
        .map(s),
    );
    args.push(out.to_string_lossy().into_owned());
    args
}

/// Arguments that write an HLS (fMP4) rendition of `input` from `start` into `out_dir`.
pub fn hls_args(
    input: &Path,
    start: f64,
    decision: &Decision,
    encoders: &Encoders,
    out_dir: &Path,
) -> Vec<String> {
    let mut args = stream_args(input, start, decision, encoders, false);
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

/// A value inside a filter graph: escaped for the filter option, then for the graph.
fn filter_value(value: &str) -> String {
    let option: String = value
        .chars()
        .flat_map(|c| match c {
            '\\' | ':' | '\'' => vec!['\\', c],
            _ => vec![c],
        })
        .collect();
    option
        .chars()
        .flat_map(|c| match c {
            '\\' | '\'' | '[' | ']' | ',' | ';' => vec!['\\', c],
            _ => vec![c],
        })
        .collect()
}

/// Input, video and audio arguments, shared by both outputs. `ts`: MP4-only flags are left out.
fn stream_args(
    input: &Path,
    start: f64,
    decision: &Decision,
    encoders: &Encoders,
    ts: bool,
) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y"]
        .map(s)
        .to_vec();
    if start > 0.0 {
        // Copied video can only start at a keyframe before `start`; converted audio would start
        // exactly at `start`, seconds later. Apple's player lines both up at their first sample, so
        // the sound would play early: start the audio from the same keyframe.
        if matches!(decision.video, Some((_, VideoPlan::Copy { .. }))) {
            args.push(s("-noaccurate_seek"));
        }
        args.extend([s("-ss"), format!("{start:.3}")]);
    }
    args.extend([s("-i"), input.to_string_lossy().into_owned()]);

    if let Some((index, plan)) = &decision.video {
        match plan {
            VideoPlan::Copy { hevc } => {
                args.extend([s("-map"), format!("0:{index}"), s("-c:v"), s("copy")]);
                if *hevc && !ts {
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
                // shortcut: without libass the stream goes without the subtitles; a full fix offers them as a DLNA caption file.
                if let Some(ordinal) = decision.burn_text.filter(|_| encoders.text_subtitles) {
                    // The subtitles filter reads the file's own times: shift to them and back
                    // around it, as the input starts at `start`.
                    chain.insert(
                        0,
                        format!(
                            "setpts=PTS+{start:.3}/TB,subtitles=filename={}:si={ordinal},setpts=PTS-STARTPTS",
                            filter_value(&input.to_string_lossy())
                        ),
                    );
                }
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
                        ]
                        .map(s),
                    );
                    if !ts {
                        args.extend([s("-tag:v"), s("hvc1")]);
                    }
                }
                args.extend([
                    s("-force_key_frames"),
                    format!("expr:gte(t,n_forced*{SEGMENT_SECONDS})"),
                ]);
            }
        }
    }

    if let Some((index, plan)) = &decision.audio {
        // From the start, converted audio begins at time zero, padded with silence when the track
        // starts late (some files delay it by a second): players that align first samples stay in
        // sync. Not after a seek: the filter would drop the audio before `start` that now lines up
        // with the copied video's keyframe.
        args.extend(audio_args(
            0,
            *index,
            plan,
            start <= 0.0,
            decision.equalizer.as_ref(),
        ));
    }
    args
}

/// The filters of an equalizer curve, as the web's Web Audio graph has them: the preamp, then a
/// low shelf, eight peaking bands at Q 1.41 and a high shelf (shelves at slope 1, Web Audio's).
/// Bands at 0 dB change nothing and are left out.
pub fn equalizer_filters(curve: &Curve) -> Vec<String> {
    let mut filters = Vec::new();
    if curve.preamp != 0.0 {
        filters.push(format!("volume={}dB", curve.preamp));
    }
    for (i, (frequency, gain)) in EQUALIZER_BANDS.iter().zip(curve.bands).enumerate() {
        if gain == 0.0 {
            continue;
        }
        filters.push(match i {
            0 => format!("lowshelf=f={frequency}:t=s:w=1:g={gain}"),
            9 => format!("highshelf=f={frequency}:t=s:w=1:g={gain}"),
            _ => format!("equalizer=f={frequency}:t=q:w=1.41:g={gain}"),
        });
    }
    filters
}

/// Input audio stream `index` as output audio stream `n`, by `plan`; `pad` starts converted audio at
/// time zero, `equalizer` runs it through a curve. Options name their stream (`:a:n`): a copy with
/// several tracks mixes copied and converted ones.
fn audio_args(
    n: usize,
    index: i64,
    plan: &AudioPlan,
    pad: bool,
    equalizer: Option<&Curve>,
) -> Vec<String> {
    let mut args = vec![s("-map"), format!("0:{index}")];
    if !matches!(plan, AudioPlan::Copy) {
        let mut filters = Vec::new();
        if pad {
            filters.push(s("aresample=async=1:first_pts=0"));
        }
        filters.extend(equalizer.map(equalizer_filters).unwrap_or_default());
        if !filters.is_empty() {
            args.extend([format!("-filter:a:{n}"), filters.join(",")]);
        }
    }
    match plan {
        AudioPlan::Copy => args.extend([format!("-c:a:{n}"), s("copy")]),
        // FLAC in MP4 is still flagged experimental in FFmpeg's muxer.
        AudioPlan::Flac { channels } => args.extend([
            format!("-c:a:{n}"),
            s("flac"),
            format!("-ac:a:{n}"),
            s(channels),
            s("-strict"),
            s("-2"),
        ]),
        AudioPlan::Aac { channels, bitrate } => args.extend([
            format!("-c:a:{n}"),
            s("aac"),
            format!("-b:a:{n}"),
            s(bitrate),
            format!("-ac:a:{n}"),
            s(channels),
        ]),
        AudioPlan::Mp3 { channels } => args.extend([
            format!("-c:a:{n}"),
            s("libmp3lame"),
            format!("-b:a:{n}"),
            s("320k"),
            format!("-ac:a:{n}"),
            s(channels),
        ]),
    }
    args
}

/// Arguments that print a text subtitle stream as WebVTT, timed from `start`.
/// `length`: at most this many seconds of it.
pub fn webvtt_args(input: &Path, start: f64, length: Option<f64>, stream: i64) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-loglevel", "error", "-nostdin"]
        .map(s)
        .to_vec();
    if start > 0.0 {
        args.extend([s("-ss"), format!("{start:.3}")]);
    }
    if let Some(length) = length {
        args.extend([s("-t"), format!("{length:.3}")]);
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

/// WebVTT timed from the start of the file, re-timed for a session that starts at `start` s:
/// cues that ended before it are dropped, the others move earlier by `start`.
pub fn shift_vtt(vtt: &str, start: f64, offset: f64, speed: f64) -> String {
    let normalized = vtt.replace("\r\n", "\n");
    let mut kept = Vec::new();
    for block in normalized.split("\n\n") {
        let mut lines: Vec<String> = block.lines().map(str::to_owned).collect();
        let Some(timing) = lines.iter_mut().find(|l| l.contains("-->")) else {
            // The header and notes stay as they are.
            if !block.trim().is_empty() {
                kept.push(block.to_owned());
            }
            continue;
        };
        let mut parts = timing.split_whitespace();
        let (Some(from), Some("-->"), Some(to)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        let settings: Vec<&str> = parts.collect();
        let (Some(from), Some(to)) = (vtt_seconds(from), vtt_seconds(to)) else {
            continue;
        };
        // The track's timing (a release at another speed, an offset), then the session's start.
        let (from, to) = (from * speed + offset, to * speed + offset);
        if to <= start {
            continue;
        }
        let mut line = format!(
            "{} --> {}",
            vtt_time((from - start).max(0.0)),
            vtt_time(to - start)
        );
        for setting in settings {
            line.push(' ');
            line.push_str(setting);
        }
        *timing = line;
        kept.push(lines.join("\n"));
    }
    kept.join("\n\n") + "\n"
}

/// `hh:mm:ss.ttt` or `mm:ss.ttt` in seconds.
fn vtt_seconds(time: &str) -> Option<f64> {
    time.split(':').try_fold(0.0, |total, part| {
        Some(total * 60.0 + part.parse::<f64>().ok()?)
    })
}

fn vtt_time(seconds: f64) -> String {
    let ms = (seconds * 1000.0).round() as u64;
    format!(
        "{:02}:{:02}:{:02}.{:03}",
        ms / 3_600_000,
        ms / 60_000 % 60,
        ms / 1000 % 60,
        ms % 1000
    )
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
            text_subtitles: true,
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
    fn streamed_music_is_a_plain_flac_or_mp3_stream() {
        let mut decision = Decision {
            method: Method::Remux,
            video: None,
            audio: Some((0, AudioPlan::Flac { channels: 2 })),
            burn_subtitle: None,
            burn_text: None,
            progressive: true,
            equalizer: None,
            reasons: vec![],
        };
        let args = ts_args(Path::new("/m/a.flac"), 0.0, &decision, &encoders()).join(" ");
        assert!(args.contains("-c:a:0 flac"), "{args}");
        assert!(args.contains("-f flac -muxdelay 0 pipe:1"), "{args}");
        assert_eq!(progressive_format(&decision).name, "stream.flac");
        decision.audio = Some((0, AudioPlan::Mp3 { channels: 2 }));
        let args = ts_args(Path::new("/m/a.flac"), 0.0, &decision, &encoders()).join(" ");
        assert!(
            args.contains("-c:a:0 libmp3lame -b:a:0 320k -ac:a:0 2"),
            "{args}"
        );
        assert!(args.contains("-f mp3 "), "{args}");
        assert_eq!(progressive_format(&decision).mime, "audio/mpeg");
    }

    #[test]
    fn progressive_streams_mpeg_ts_to_stdout_and_draws_text_subtitles_in() {
        let decision = Decision {
            method: Method::Transcode,
            video: Some((
                0,
                VideoPlan::Encode {
                    codec: VideoCodec::H264,
                    height: Some(1080),
                    bitrate: 8_000_000,
                    tonemap: false,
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
            burn_text: Some(1),
            progressive: true,
            equalizer: None,
            reasons: vec![],
        };
        let args = ts_args(
            Path::new("/m/It's: a [cut].mkv"),
            600.0,
            &decision,
            &encoders(),
        )
        .join(" ");
        assert!(
            args.contains("-ss 600.000 -i /m/It's: a [cut].mkv"),
            "{args}"
        );
        assert!(
            args.contains(r"-vf setpts=PTS+600.000/TB,subtitles=filename=/m/It\\\'s\\: a \[cut\].mkv:si=1,setpts=PTS-STARTPTS,scale=-2:1080"),
            "{args}"
        );
        assert!(args.ends_with("-f mpegts -muxdelay 0 pipe:1"), "{args}");
        assert!(!args.contains("hls"), "{args}");

        let copy = Decision {
            method: Method::Remux,
            video: Some((0, VideoPlan::Copy { hevc: true })),
            audio: Some((1, AudioPlan::Copy)),
            burn_subtitle: None,
            burn_text: None,
            progressive: true,
            equalizer: None,
            reasons: vec![],
        };
        let args = ts_args(Path::new("/m/movie.mkv"), 0.0, &copy, &encoders()).join(" ");
        assert!(
            args.contains("-map 0:0 -c:v copy -map"),
            "MPEG-TS takes no hvc1 tag: {args}"
        );
    }

    #[test]
    fn an_offline_copy_is_one_faststart_mp4_reporting_progress() {
        let copy = Decision {
            method: Method::Remux,
            video: Some((0, VideoPlan::Copy { hevc: true })),
            audio: Some((1, AudioPlan::Copy)),
            burn_subtitle: None,
            burn_text: None,
            progressive: false,
            equalizer: None,
            reasons: vec![],
        };
        let args = mp4_args(
            Path::new("/m/movie.mkv"),
            &copy,
            &[(
                2,
                AudioPlan::Aac {
                    channels: 6,
                    bitrate: 640_000,
                },
            )],
            &encoders(),
            Path::new("/c/1-2.part.mp4"),
        )
        .join(" ");
        assert!(args.contains("-i /m/movie.mkv"), "{args}");
        assert!(args.contains("-c:v copy"), "{args}");
        // The first track copied and default; a second language converted, not default.
        assert!(args.contains("-map 0:1 -c:a:0 copy"), "{args}");
        assert!(
            args.contains("-map 0:2 -filter:a:1 aresample=async=1:first_pts=0 -c:a:1 aac -b:a:1 640000 -ac:a:1 6 -disposition:a:1 0"),
            "{args}"
        );
        assert!(args.contains("-disposition:a:0 default"), "{args}");
        assert!(
            args.ends_with("-movflags +faststart -progress pipe:1 -nostats -f mp4 /c/1-2.part.mp4"),
            "{args}"
        );
        assert!(!args.contains("hls"), "{args}");
    }

    #[test]
    fn remux_copies_video_and_converts_audio_to_flac() {
        let decision = Decision {
            method: Method::Remux,
            video: Some((0, VideoPlan::Copy { hevc: true })),
            audio: Some((1, AudioPlan::Flac { channels: 6 })),
            burn_subtitle: None,
            burn_text: None,
            progressive: false,
            equalizer: None,
            reasons: vec![],
        };
        let args = joined(&decision, 600.0);
        assert!(args.contains("-ss 600.000 -i /m/movie.mkv"), "{args}");
        assert!(args.contains("-map 0:0 -c:v copy -tag:v hvc1"), "{args}");
        assert!(
            args.contains("-map 0:1 -c:a:0 flac -ac:a:0 6 -strict -2"),
            "{args}"
        );
        assert!(
            args.contains("-hls_segment_type fmp4") && args.ends_with("/t/abc/index.m3u8"),
            "{args}"
        );
    }

    #[test]
    fn copied_video_and_converted_audio_start_together() {
        let decision = Decision {
            method: Method::Remux,
            video: Some((0, VideoPlan::Copy { hevc: false })),
            audio: Some((
                1,
                AudioPlan::Aac {
                    channels: 2,
                    bitrate: 192_000,
                },
            )),
            burn_subtitle: None,
            burn_text: None,
            progressive: false,
            equalizer: None,
            reasons: vec![],
        };
        let args = joined(&decision, 1440.0);
        assert!(args.contains("-noaccurate_seek -ss 1440.000 -i"), "{args}");
        assert!(args.contains("-map 0:1 -c:a:0 aac"), "{args}");
        // From the start: no seek to adjust, and a late audio track is padded from zero.
        let from_start = joined(&decision, 0.0);
        assert!(!from_start.contains("-noaccurate_seek"), "{from_start}");
        assert!(
            from_start.contains("-map 0:1 -filter:a:0 aresample=async=1:first_pts=0 -c:a:0 aac"),
            "{from_start}"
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
            burn_text: None,
            progressive: false,
            equalizer: None,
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
        assert!(
            args.contains("-c:a:0 aac -b:a:0 192000 -ac:a:0 2"),
            "{args}"
        );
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
            burn_text: None,
            progressive: false,
            equalizer: None,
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
            burn_text: None,
            progressive: false,
            equalizer: None,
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
        let args = webvtt_args(Path::new("/m/a.mkv"), 90.5, Some(180.0), 3).join(" ");
        assert_eq!(
            args,
            "-hide_banner -loglevel error -nostdin -ss 90.500 -t 180.000 -i /m/a.mkv -map 0:3 -f webvtt -"
        );
        let whole = webvtt_args(Path::new("/m/a.mkv"), 0.0, None, 3).join(" ");
        assert_eq!(
            whole,
            "-hide_banner -loglevel error -nostdin -i /m/a.mkv -map 0:3 -f webvtt -"
        );
    }

    #[test]
    fn webvtt_moves_to_the_session_start() {
        let vtt = "WEBVTT\r\n\r\n00:00:05.000 --> 00:00:08.000\r\nGone\r\n\r\n1\n00:01:29.000 --> 00:01:32.250 align:start\nSpans\nthe start\n\n02:00.000 --> 02:01.500\nLater\n";
        assert_eq!(
            shift_vtt(vtt, 90.5, 0.0, 1.0),
            "WEBVTT\n\n1\n00:00:00.000 --> 00:00:01.750 align:start\nSpans\nthe start\n\n00:00:29.500 --> 00:00:31.000\nLater\n"
        );
        assert!(shift_vtt(vtt, 0.0, 0.0, 1.0).contains("00:00:05.000 --> 00:00:08.000\nGone"));
        // A track's timing: 25 fps cues for a 23.976 fps release, 1.5 s later; then the start.
        let speed = 25.0 / 23.976;
        let timed = shift_vtt(
            "WEBVTT\n\n00:01:40.000 --> 00:01:42.000\nLate\n",
            10.0,
            1.5,
            speed,
        );
        assert!(
            timed.contains("00:01:35.771 --> 00:01:37.856\nLate"),
            "{timed}"
        );
        // Moved before the start: gone.
        assert!(!shift_vtt(vtt, 0.0, -10.0, 1.0).contains("Gone"));
    }
}
