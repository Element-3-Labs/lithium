//! Chooses how a file reaches a client: as is, repackaged, or converted, keeping the most quality.

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::media::{AudioStream, MediaInfo, VideoStream};

/// What the client can play, as it reports it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, ToSchema)]
pub struct Capabilities {
    /// Containers playable as files, e.g. `mp4`, `webm`, `mp3`, `flac`.
    #[serde(default)]
    pub containers: Vec<String>,
    /// e.g. `h264`, `hevc`, `av1`, `vp9`.
    #[serde(default)]
    pub video_codecs: Vec<String>,
    /// e.g. `aac`, `flac`, `opus`, `mp3`, `ac3`, `eac3`, `alac`.
    #[serde(default)]
    pub audio_codecs: Vec<String>,
    /// Plays HLS with fMP4 segments (natively or via MSE).
    #[serde(default)]
    pub hls: bool,
    /// Decodes and displays HDR10.
    #[serde(default)]
    pub hdr: bool,
    /// Largest video height it decodes, e.g. 2160.
    pub max_height: Option<i64>,
    /// Most audio channels it outputs, e.g. 2, 6, 8.
    pub max_audio_channels: Option<i64>,
    /// FLAC inside HLS plays silent here (Apple's player), though FLAC files play: conversions
    /// then use AAC, while FLAC files still play as they are.
    #[serde(default)]
    pub hls_flac_silent: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, ToSchema)]
pub struct PlaybackRequest {
    pub capabilities: Capabilities,
    /// Audio stream index (from media info); default track when absent.
    pub audio_stream: Option<i64>,
    /// Subtitle stream index; image subtitles are burned into the picture.
    pub subtitle_stream: Option<i64>,
    /// Start position in seconds.
    pub start: Option<f64>,
    /// Bitrate cap in bits per second (quality on request); original quality when absent.
    pub max_bitrate: Option<i64>,
    /// For a casting device: the session's URLs are absolute, on the server's LAN address.
    #[serde(default)]
    pub lan: bool,
    /// For a device that can't play HLS (a DLNA TV): conversions are one continuous MPEG-TS
    /// stream (`…/stream.ts`), and chosen subtitles are drawn into the picture.
    #[serde(default)]
    pub progressive: bool,
    /// Music: the person's equalizer curve for this song. Not flat, the audio is converted with it
    /// (the server checks each gain is within ±12 dB).
    pub equalizer: Option<Curve>,
    /// Music: the volume leveling gain (dB) the device can't apply itself (an iPhone; a boost on
    /// a TV): not zero, the audio is converted with it (the server checks it's within −40 to +20 dB).
    #[serde(default)]
    pub gain_db: Option<f32>,
    /// From a linked server: who listens there (a name made up for the time they do), so the
    /// songs one device loads ahead count as one stream.
    #[serde(default)]
    pub listener: Option<String>,
    /// The user's preferred audio language (ISO 639-2), set by the server from the account.
    #[serde(skip)]
    pub preferred_audio_language: Option<String>,
}

/// The bands' centre frequencies (Hz), as the clients' equalizer has them.
pub const EQUALIZER_BANDS: [u32; 10] = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/// An equalizer curve: the gain (dB) of each of [`EQUALIZER_BANDS`], and a preamp (dB).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Curve {
    pub bands: [f32; 10],
    pub preamp: f32,
}

impl Curve {
    /// Changes nothing: every gain and the preamp are zero.
    pub fn is_flat(&self) -> bool {
        self.preamp == 0.0 && self.bands.iter().all(|g| *g == 0.0)
    }
}

/// ISO 639-2 bibliographic and terminology codes of the same language.
const LANGUAGE_SYNONYMS: [(&str, &str); 20] = [
    ("alb", "sqi"),
    ("arm", "hye"),
    ("baq", "eus"),
    ("bur", "mya"),
    ("chi", "zho"),
    ("cze", "ces"),
    ("dut", "nld"),
    ("fre", "fra"),
    ("geo", "kat"),
    ("ger", "deu"),
    ("gre", "ell"),
    ("ice", "isl"),
    ("mac", "mkd"),
    ("mao", "mri"),
    ("may", "msa"),
    ("per", "fas"),
    ("rum", "ron"),
    ("slo", "slk"),
    ("tib", "bod"),
    ("wel", "cym"),
];

/// Whether two ISO 639-2 codes name the same language (`fre` = `fra`).
pub fn same_language(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
        || LANGUAGE_SYNONYMS.iter().any(|(x, y)| {
            (a.eq_ignore_ascii_case(x) && b.eq_ignore_ascii_case(y))
                || (a.eq_ignore_ascii_case(y) && b.eq_ignore_ascii_case(x))
        })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Method {
    /// The file as is.
    Direct,
    /// Video copied, repackaged as HLS; audio copied or converted.
    Remux,
    /// Video re-encoded.
    Transcode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VideoCodec {
    H264,
    /// HEVC Main10 with HDR10 metadata kept.
    Hevc10Hdr,
}

#[derive(Debug, Clone, PartialEq)]
pub enum VideoPlan {
    Copy {
        hevc: bool,
    },
    Encode {
        codec: VideoCodec,
        height: Option<i64>,
        bitrate: i64,
        tonemap: bool,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum AudioPlan {
    Copy,
    Flac {
        channels: i64,
    },
    Aac {
        channels: i64,
        bitrate: i64,
    },
    /// Music to a device that takes no FLAC (a progressive stream only).
    Mp3 {
        channels: i64,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Decision {
    pub method: Method,
    /// Video stream index and what to do with it.
    pub video: Option<(i64, VideoPlan)>,
    /// Audio stream index and what to do with it.
    pub audio: Option<(i64, AudioPlan)>,
    /// Image subtitle stream burned into the picture.
    pub burn_subtitle: Option<i64>,
    /// Text subtitle burned into the picture (progressive output), as its position among the
    /// file's subtitle streams (FFmpeg's `si`).
    pub burn_text: Option<usize>,
    /// Conversions are one MPEG-TS stream instead of HLS.
    pub progressive: bool,
    /// The equalizer curve the converted audio goes through (never flat).
    pub equalizer: Option<Curve>,
    /// Plain-language explanation, shown to curious users.
    pub reasons: Vec<String>,
}

pub fn is_image_subtitle(codec: &str) -> bool {
    matches!(
        codec,
        "hdmv_pgs_subtitle" | "dvd_subtitle" | "dvb_subtitle" | "xsub"
    )
}

/// Names people recognize.
pub fn codec_name(codec: &str) -> String {
    match codec {
        "h264" => "H.264".into(),
        "hevc" => "HEVC".into(),
        "av1" => "AV1".into(),
        "vp9" => "VP9".into(),
        "mpeg4" => "MPEG-4".into(),
        "ac3" => "Dolby Digital".into(),
        "eac3" => "Dolby Digital Plus".into(),
        "truehd" => "Dolby TrueHD".into(),
        "dts" => "DTS".into(),
        "aac" => "AAC".into(),
        "flac" => "FLAC".into(),
        "alac" => "ALAC".into(),
        "opus" => "Opus".into(),
        "mp3" => "MP3".into(),
        other => other.to_uppercase(),
    }
}

fn layout(channels: i64) -> String {
    match channels {
        1 => "mono".into(),
        2 => "stereo".into(),
        n => format!("{}.1", n - 1),
    }
}

/// Height allowed by a bitrate cap.
fn cap_height(cap: i64) -> i64 {
    match cap {
        c if c >= 20_000_000 => 2160,
        c if c >= 8_000_000 => 1080,
        c if c >= 4_000_000 => 720,
        c if c >= 1_500_000 => 480,
        _ => 360,
    }
}

fn has(list: &[String], value: &str) -> bool {
    list.iter().any(|item| item.eq_ignore_ascii_case(value))
}

/// The cheapest way to play `info` on this client that keeps the most quality.
/// `Err` holds a plain message when the client cannot play the file at all.
pub fn decide(info: &MediaInfo, request: &PlaybackRequest) -> Result<Decision, String> {
    let caps = &request.capabilities;
    let video = info.video.first();
    if video.is_none() && info.audio.is_empty() {
        return Err("This file has no audio or video to play.".into());
    }
    let default_audio = info.audio.iter().find(|a| a.default).or(info.audio.first());
    let preferred_audio = request
        .preferred_audio_language
        .as_deref()
        .and_then(|wanted| {
            info.audio.iter().find(|a| {
                a.language
                    .as_deref()
                    .is_some_and(|l| same_language(l, wanted))
            })
        });
    let audio = request
        .audio_stream
        .and_then(|index| info.audio.iter().find(|a| a.index == index))
        .or(preferred_audio)
        .or(default_audio);
    let chosen = request
        .subtitle_stream
        .and_then(|index| info.subtitles.iter().position(|s| s.index == index));
    let burn = chosen
        .map(|p| &info.subtitles[p])
        .filter(|s| is_image_subtitle(&s.codec))
        .map(|s| s.index);
    // A device that can't switch subtitles gets text ones drawn in too.
    let burn_text =
        chosen.filter(|&p| request.progressive && !is_image_subtitle(&info.subtitles[p].codec));
    // A cap only matters when the source is above it.
    let cap = request
        .max_bitrate
        .filter(|&cap| info.bitrate.is_none_or(|bitrate| bitrate > cap));
    let max_channels = caps.max_audio_channels.unwrap_or(2).max(1);
    // A curve that changes the sound needs the audio converted, as a leveling gain does: it joins
    // the curve's preamp (one `volume` filter).
    let curve = request
        .equalizer
        .clone()
        .filter(|curve| audio.is_some() && !curve.is_flat());
    let gain = request.gain_db.filter(|g| audio.is_some() && *g != 0.0);
    let equalizer = match (curve.clone(), gain) {
        (curve, None) => curve,
        (Some(curve), Some(gain)) => Some(Curve {
            preamp: curve.preamp + gain,
            ..curve
        }),
        (None, Some(gain)) => Some(Curve {
            bands: [0.0; 10],
            preamp: gain,
        }),
    };

    let mut reasons = Vec::new();
    let video_fits = video.is_none_or(|v| video_fits(v, caps, cap, burn, burn_text, &mut reasons));
    let audio_fits = equalizer.is_none()
        && audio.is_none_or(|a| {
            has(&caps.audio_codecs, &a.codec) && a.channels.unwrap_or(2) <= max_channels
        });
    let default_track = match (audio, default_audio) {
        (Some(a), Some(d)) => a.index == d.index,
        _ => true,
    };

    if has(&caps.containers, &info.container)
        && video_fits
        && audio_fits
        && default_track
        && cap.is_none()
    {
        return Ok(Decision {
            method: Method::Direct,
            video: video.map(|v| {
                (
                    v.index,
                    VideoPlan::Copy {
                        hevc: v.codec == "hevc",
                    },
                )
            }),
            audio: audio.map(|a| (a.index, AudioPlan::Copy)),
            burn_subtitle: None,
            burn_text: None,
            progressive: request.progressive,
            equalizer: None,
            reasons: vec!["Plays as is: nothing is converted.".into()],
        });
    }
    // Converting from here. Inside HLS's MP4 segments: never MP3 (a device that plays MP3 files
    // may not play it there: Chrome doesn't), and FLAC only where the device plays it.
    let left_out = |c: &String| {
        (caps.hls_flac_silent && c.eq_ignore_ascii_case("flac"))
            || (!request.progressive && c.eq_ignore_ascii_case("mp3"))
    };
    let hls_audio;
    let caps = if !caps.audio_codecs.iter().any(left_out) {
        caps
    } else {
        hls_audio = Capabilities {
            audio_codecs: caps
                .audio_codecs
                .iter()
                .filter(|c| !left_out(c))
                .cloned()
                .collect(),
            ..caps.clone()
        };
        &hls_audio
    };
    let audio_fits = equalizer.is_none()
        && audio.is_none_or(|a| {
            has(&caps.audio_codecs, &a.codec) && a.channels.unwrap_or(2) <= max_channels
        });
    if !caps.hls && !request.progressive {
        return Err(
            "This device can only play files as they are, and this one needs converting.".into(),
        );
    }
    if !has(&caps.containers, &info.container) && video_fits && audio_fits {
        reasons.push(format!(
            "Repackaged from {} for this device; nothing is re-encoded.",
            info.container.to_uppercase()
        ));
    }
    if !default_track {
        reasons.push("Repackaged to play the chosen audio track.".into());
    }
    if curve.is_some() {
        reasons.push("Converted to play through your equalizer.".into());
    }
    if gain.is_some() {
        reasons.push("Converted to level its volume.".into());
    }

    let audio_plan = audio.map(|a| {
        let plan = if request.progressive && video.is_none() {
            // Streamed music is a plain audio file: FLAC, else MP3.
            music_stream(a, caps, max_channels, &mut reasons)
        } else {
            audio_plan(a, caps, cap, max_channels, audio_fits, &mut reasons)
        };
        (a.index, plan)
    });
    let video_plan = video.map(|v| {
        let plan = if video_fits {
            VideoPlan::Copy {
                hevc: v.codec == "hevc",
            }
        } else {
            encode_plan(v, info.bitrate, caps, cap, &audio_plan)
        };
        (v.index, plan)
    });
    let method = match &video_plan {
        Some((_, VideoPlan::Encode { .. })) => Method::Transcode,
        _ => Method::Remux,
    };
    Ok(Decision {
        method,
        video: video_plan,
        audio: audio_plan,
        burn_subtitle: burn,
        burn_text,
        progressive: request.progressive,
        equalizer,
        reasons,
    })
}

fn video_fits(
    v: &VideoStream,
    caps: &Capabilities,
    cap: Option<i64>,
    burn: Option<i64>,
    burn_text: Option<usize>,
    reasons: &mut Vec<String>,
) -> bool {
    if !has(&caps.video_codecs, &v.codec) {
        reasons.push(format!(
            "This device can’t decode {} video, so it is converted.",
            codec_name(&v.codec)
        ));
        return false;
    }
    if v.hdr.is_some() && !caps.hdr {
        reasons.push(
            "This screen doesn’t show HDR, so the picture is converted to standard range.".into(),
        );
        return false;
    }
    if let (Some(height), Some(max)) = (v.height, caps.max_height)
        && height > max
    {
        reasons.push(format!(
            "This device plays up to {max}p, so the {height}p picture is scaled down."
        ));
        return false;
    }
    if let Some(cap) = cap {
        reasons.push(format!(
            "Converted to fit {} Mb/s, as requested.",
            cap as f64 / 1_000_000.0
        ));
        return false;
    }
    if burn.is_some() {
        reasons.push("The chosen subtitles are images, so they are drawn into the picture.".into());
        return false;
    }
    if burn_text.is_some() {
        reasons
            .push("This device can't switch subtitles, so they are drawn into the picture.".into());
        return false;
    }
    true
}

/// An extra audio track kept offline (another language): copied when the device plays it, else
/// AAC at a high rate (it's kept, not streamed).
pub fn offline_audio(a: &AudioStream, caps: &Capabilities) -> AudioPlan {
    let channels = a.channels.unwrap_or(2);
    if has(&caps.audio_codecs, &a.codec) && channels <= caps.max_audio_channels.unwrap_or(2).max(1)
    {
        return AudioPlan::Copy;
    }
    let channels = channels
        .min(caps.max_audio_channels.unwrap_or(2).max(1))
        .min(6);
    AudioPlan::Aac {
        channels,
        bitrate: if channels > 2 { 640_000 } else { 256_000 },
    }
}

fn audio_plan(
    a: &AudioStream,
    caps: &Capabilities,
    cap: Option<i64>,
    max_channels: i64,
    fits: bool,
    reasons: &mut Vec<String>,
) -> AudioPlan {
    let source = a.channels.unwrap_or(2);
    let channels = source.min(max_channels);
    if fits && cap.is_none() {
        return AudioPlan::Copy;
    }
    let from = format!("{} {}", codec_name(&a.codec), layout(source));
    if cap.is_none() && has(&caps.audio_codecs, "flac") {
        reasons.push(format!(
            "Audio {from} converted to FLAC {} (lossless).",
            layout(channels)
        ));
        return AudioPlan::Flac { channels };
    }
    // shortcut: lossless music converted for the equalizer on Apple's player (FLAC in HLS plays
    // silent there) loses to AAC. ALAC in HLS would keep it lossless, but whether it plays with
    // sound couldn't be checked: FLAC in HLS loads and runs its clock too, in silence.
    // A low cap is for a slow connection: stereo, at a rate that leaves the picture its share.
    let low = cap.filter(|&cap| cap <= 2_000_000);
    let channels = channels.min(if low.is_some() { 2 } else { 6 });
    let bitrate = match low {
        Some(cap) => (cap / 8).clamp(96_000, 192_000),
        None if channels > 2 => 512_000,
        None => 192_000,
    };
    reasons.push(format!(
        "Audio {from} converted to AAC {}.",
        layout(channels)
    ));
    AudioPlan::Aac { channels, bitrate }
}

/// A progressive stream of music: FLAC when the device takes it, else MP3 (stereo at most).
fn music_stream(
    a: &AudioStream,
    caps: &Capabilities,
    max_channels: i64,
    reasons: &mut Vec<String>,
) -> AudioPlan {
    let from = codec_name(&a.codec);
    let channels = a.channels.unwrap_or(2).min(max_channels);
    if has(&caps.audio_codecs, "flac") {
        reasons.push(format!(
            "{from} converted to FLAC (lossless) for this device."
        ));
        return AudioPlan::Flac { channels };
    }
    reasons.push(format!("{from} converted to MP3 for this device."));
    AudioPlan::Mp3 {
        channels: channels.min(2),
    }
}

fn encode_plan(
    v: &VideoStream,
    source_bitrate: Option<i64>,
    caps: &Capabilities,
    cap: Option<i64>,
    audio: &Option<(i64, AudioPlan)>,
) -> VideoPlan {
    let hdr = v.hdr.is_some();
    let keep_hdr = hdr && caps.hdr && has(&caps.video_codecs, "hevc") && cap.is_none();
    let limit = caps
        .max_height
        .unwrap_or(2160)
        .min(cap.map_or(i64::MAX, cap_height));
    let height = v.height.filter(|&h| h > limit).map(|_| limit);
    let out_height = height.or(v.height).unwrap_or(1080);
    let bitrate = match cap {
        Some(cap) => {
            let audio_bitrate = match audio {
                Some((_, AudioPlan::Aac { bitrate, .. })) => *bitrate,
                _ => 192_000,
            };
            (cap * 85 / 100 - audio_bitrate).max(300_000)
        }
        None => {
            let ceiling = if out_height > 1080 {
                40_000_000
            } else if out_height > 720 {
                20_000_000
            } else {
                8_000_000
            };
            // H.264 needs more bits than HEVC for the same picture; 1.3× the source, capped.
            source_bitrate.map_or(ceiling, |b| (b * 13 / 10).min(ceiling))
        }
    };
    VideoPlan::Encode {
        codec: if keep_hdr {
            VideoCodec::Hevc10Hdr
        } else {
            VideoCodec::H264
        },
        height,
        bitrate,
        tonemap: hdr && !keep_hdr,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::{AudioStream, SubtitleStream, VideoStream};

    fn video(codec: &str, height: i64, hdr: bool) -> VideoStream {
        VideoStream {
            index: 0,
            codec: codec.into(),
            profile: None,
            width: Some(height * 16 / 9),
            height: Some(height),
            frame_rate: Some(23.976),
            bit_depth: None,
            hdr: hdr.then(|| "HDR10".into()),
        }
    }

    fn audio(index: i64, codec: &str, channels: i64, default: bool) -> AudioStream {
        AudioStream {
            index,
            codec: codec.into(),
            profile: None,
            channels: Some(channels),
            sample_rate: Some(48_000),
            language: None,
            title: None,
            default,
        }
    }

    fn info(container: &str, video: Option<VideoStream>, audio: Vec<AudioStream>) -> MediaInfo {
        MediaInfo {
            container: container.into(),
            duration: Some(6000.0),
            bitrate: Some(30_000_000),
            video: video.into_iter().collect(),
            audio,
            subtitles: vec![],
        }
    }

    /// Chrome on a Mac: HEVC and HDR, no Dolby, HLS through MSE, stereo output.
    #[test]
    fn apples_player_gets_flac_files_as_they_are_and_conversions_in_aac() {
        let apple = Capabilities {
            containers: vec!["mp4".into(), "flac".into(), "mp3".into()],
            video_codecs: vec!["h264".into()],
            audio_codecs: vec!["aac".into(), "flac".into(), "mp3".into()],
            hls: true,
            max_audio_channels: Some(2),
            hls_flac_silent: true,
            ..Capabilities::default()
        };
        let request = PlaybackRequest {
            capabilities: apple,
            ..PlaybackRequest::default()
        };
        // A FLAC song: the original file, nothing converted.
        let song = decide(
            &info("flac", None, vec![audio(0, "flac", 2, true)]),
            &request,
        )
        .unwrap();
        assert_eq!(song.method, Method::Direct);
        // A video repackaged into HLS: its FLAC sound becomes AAC (FLAC would play silent there).
        let film = decide(
            &info(
                "matroska",
                Some(video("h264", 1080, false)),
                vec![audio(1, "flac", 2, true)],
            ),
            &request,
        )
        .unwrap();
        assert_eq!(film.method, Method::Remux);
        assert!(
            matches!(film.audio, Some((1, AudioPlan::Aac { .. }))),
            "{:?}",
            film.audio
        );
    }

    fn chrome() -> Capabilities {
        Capabilities {
            containers: vec!["mp4".into(), "webm".into(), "mp3".into(), "flac".into()],
            video_codecs: vec!["h264".into(), "hevc".into(), "vp9".into(), "av1".into()],
            audio_codecs: vec!["aac".into(), "flac".into(), "opus".into(), "mp3".into()],
            hls: true,
            hdr: true,
            max_height: Some(2160),
            max_audio_channels: Some(6),
            hls_flac_silent: false,
        }
    }

    /// `chromecastCapabilities(false)` in `packages/core`.
    fn chromecast() -> Capabilities {
        Capabilities {
            containers: vec!["mp4".into(), "m4v".into(), "webm".into()],
            video_codecs: vec!["h264".into()],
            audio_codecs: vec![
                "aac".into(),
                "mp3".into(),
                "opus".into(),
                "ac3".into(),
                "eac3".into(),
            ],
            hls: true,
            hdr: false,
            max_height: Some(1080),
            max_audio_channels: Some(6),
            hls_flac_silent: false,
        }
    }

    #[test]
    fn a_progressive_device_converts_without_hls_and_gets_text_subtitles_drawn_in() {
        let tv = Capabilities {
            containers: vec!["mp4".into(), "mpegts".into()],
            video_codecs: vec!["h264".into()],
            audio_codecs: vec!["aac".into(), "ac3".into(), "mp3".into()],
            hls: false,
            hdr: false,
            max_height: Some(1080),
            max_audio_channels: Some(6),
            hls_flac_silent: false,
        };
        let mut file = info(
            "mkv",
            Some(video("hevc", 1080, false)),
            vec![audio(1, "aac", 2, true)],
        );
        file.subtitles = ["hdmv_pgs_subtitle", "subrip"]
            .iter()
            .enumerate()
            .map(|(i, codec)| SubtitleStream {
                index: 2 + i as i64,
                codec: (*codec).into(),
                language: Some("eng".into()),
                title: None,
                default: false,
                forced: false,
            })
            .collect();
        let mut req = request(tv);
        assert!(
            decide(&file, &req).is_err(),
            "without progressive, a no-HLS device can't convert"
        );
        req.progressive = true;
        req.subtitle_stream = Some(3);
        let d = decide(&file, &req).unwrap();
        assert_eq!(d.method, Method::Transcode);
        assert!(d.progressive);
        assert_eq!((d.burn_text, d.burn_subtitle), (Some(1), None));

        // A file it plays as is still plays directly, unless subtitles are chosen.
        let mp4 = info(
            "mp4",
            Some(video("h264", 1080, false)),
            vec![audio(1, "aac", 2, true)],
        );
        let mut plain = request(req.capabilities.clone());
        plain.progressive = true;
        assert_eq!(decide(&mp4, &plain).unwrap().method, Method::Direct);
    }

    #[test]
    fn music_streamed_to_a_speaker_is_flac_else_mp3() {
        let speaker = |codecs: &[&str]| Capabilities {
            containers: vec!["mp3".into()],
            audio_codecs: codecs.iter().map(|c| (*c).into()).collect(),
            max_audio_channels: Some(2),
            ..Capabilities::default()
        };
        let flac = info("flac", None, vec![audio(0, "flac", 6, true)]);
        let mut req = request(speaker(&["flac", "mp3"]));
        req.progressive = true;
        let d = decide(&flac, &req).unwrap();
        assert_eq!(d.audio, Some((0, AudioPlan::Flac { channels: 2 })));
        req.capabilities = speaker(&["mp3", "aac"]);
        let d = decide(&flac, &req).unwrap();
        assert_eq!(d.audio, Some((0, AudioPlan::Mp3 { channels: 2 })));
        // A file it takes plays as it is.
        let mp3 = info("mp3", None, vec![audio(0, "mp3", 2, true)]);
        assert_eq!(decide(&mp3, &req).unwrap().method, Method::Direct);
    }

    #[test]
    fn a_chromecast_plays_h264_mp4_directly_and_gets_hevc_and_4k_converted() {
        let mp4 = info(
            "mp4",
            Some(video("h264", 1080, false)),
            vec![audio(1, "aac", 2, true)],
        );
        assert_eq!(
            decide(&mp4, &request(chromecast())).unwrap().method,
            Method::Direct
        );
        let mkv = info(
            "mkv",
            Some(video("h264", 1080, false)),
            vec![audio(1, "ac3", 6, true)],
        );
        assert_eq!(
            decide(&mkv, &request(chromecast())).unwrap().method,
            Method::Remux
        );
        for (codec, height) in [("hevc", 1080), ("h264", 2160)] {
            let file = info(
                "mkv",
                Some(video(codec, height, false)),
                vec![audio(1, "aac", 2, true)],
            );
            assert_eq!(
                decide(&file, &request(chromecast())).unwrap().method,
                Method::Transcode,
                "{codec} {height}p"
            );
        }
    }

    fn request(caps: Capabilities) -> PlaybackRequest {
        PlaybackRequest {
            capabilities: caps,
            ..PlaybackRequest::default()
        }
    }

    #[test]
    fn mkv_hevc_ac3_in_chrome_is_remuxed_with_lossless_audio() {
        let file = info(
            "mkv",
            Some(video("hevc", 1600, true)),
            vec![audio(1, "ac3", 6, true), audio(2, "ac3", 6, false)],
        );
        let d = decide(&file, &request(chrome())).unwrap();
        assert_eq!(d.method, Method::Remux);
        assert_eq!(
            d.video,
            Some((0, VideoPlan::Copy { hevc: true })),
            "4K HDR kept untouched"
        );
        assert_eq!(d.audio, Some((1, AudioPlan::Flac { channels: 6 })));
        assert!(
            d.reasons
                .iter()
                .any(|r| r.contains("Dolby Digital 5.1 converted to FLAC 5.1 (lossless)")),
            "{:?}",
            d.reasons
        );
    }

    #[test]
    fn mp3_is_never_copied_into_hls() {
        // An old AVI: Xvid and MP3. Chrome plays MP3 files, but not MP3 inside HLS's MP4 segments.
        let file = info(
            "avi",
            Some(video("mpeg4", 720, false)),
            vec![audio(1, "mp3", 2, true)],
        );
        let d = decide(&file, &request(chrome())).unwrap();
        assert!(
            matches!(
                d.audio,
                Some((1, AudioPlan::Flac { .. } | AudioPlan::Aac { .. }))
            ),
            "{:?}",
            d.audio
        );
        // A plain MP3 file still plays as it is.
        let song = info("mp3", None, vec![audio(0, "mp3", 2, true)]);
        assert_eq!(
            decide(&song, &request(chrome())).unwrap().method,
            Method::Direct
        );
    }

    #[test]
    fn compatible_mp4_plays_directly() {
        let file = info(
            "mp4",
            Some(video("h264", 1080, false)),
            vec![audio(1, "aac", 2, true)],
        );
        assert_eq!(
            decide(&file, &request(chrome())).unwrap().method,
            Method::Direct
        );
    }

    #[test]
    fn hevc_on_a_device_without_hevc_is_transcoded_to_h264() {
        let mut caps = chrome();
        caps.video_codecs = vec!["h264".into()];
        let file = info(
            "mkv",
            Some(video("hevc", 1080, false)),
            vec![audio(1, "aac", 2, true)],
        );
        let d = decide(&file, &request(caps)).unwrap();
        assert_eq!(d.method, Method::Transcode);
        assert!(matches!(
            d.video,
            Some((
                _,
                VideoPlan::Encode {
                    codec: VideoCodec::H264,
                    tonemap: false,
                    height: None,
                    ..
                }
            ))
        ));
        assert_eq!(d.audio, Some((1, AudioPlan::Copy)));
    }

    #[test]
    fn hdr_on_an_sdr_screen_is_tonemapped_at_full_resolution() {
        let mut caps = chrome();
        caps.hdr = false;
        let file = info(
            "mkv",
            Some(video("hevc", 2160, true)),
            vec![audio(1, "aac", 2, true)],
        );
        let d = decide(&file, &request(caps)).unwrap();
        assert!(
            matches!(
                d.video,
                Some((
                    _,
                    VideoPlan::Encode {
                        codec: VideoCodec::H264,
                        tonemap: true,
                        height: None,
                        ..
                    }
                ))
            ),
            "{:?}",
            d.video
        );
    }

    #[test]
    fn hdr_kept_when_reencoding_for_an_hdr_hevc_client() {
        let file = info(
            "mkv",
            Some(video("hevc", 2160, true)),
            vec![audio(1, "aac", 2, true)],
        );
        let mut req = request(chrome());
        req.subtitle_stream = Some(3);
        let mut with_pgs = file.clone();
        with_pgs.subtitles = vec![SubtitleStream {
            index: 3,
            codec: "hdmv_pgs_subtitle".into(),
            language: Some("eng".into()),
            title: None,
            default: false,
            forced: false,
        }];
        let d = decide(&with_pgs, &req).unwrap();
        assert_eq!(d.burn_subtitle, Some(3));
        assert!(
            matches!(
                d.video,
                Some((
                    _,
                    VideoPlan::Encode {
                        codec: VideoCodec::Hevc10Hdr,
                        tonemap: false,
                        ..
                    }
                ))
            ),
            "{:?}",
            d.video
        );
    }

    #[test]
    fn preferred_audio_language_picks_the_track_unless_one_is_chosen() {
        let mut english = audio(1, "aac", 2, true);
        english.language = Some("eng".into());
        let mut french = audio(2, "aac", 2, false);
        french.language = Some("fra".into());
        let file = info(
            "mp4",
            Some(video("h264", 1080, false)),
            vec![english, french],
        );
        let chosen = |req: &PlaybackRequest| decide(&file, req).unwrap().audio.map(|(i, _)| i);

        let mut req = request(chrome());
        assert_eq!(chosen(&req), Some(1));
        req.preferred_audio_language = Some("fre".into());
        assert_eq!(chosen(&req), Some(2), "fre and fra are the same language");
        req.audio_stream = Some(1);
        assert_eq!(chosen(&req), Some(1), "an explicit track wins");
        req.audio_stream = None;
        req.preferred_audio_language = Some("jpn".into());
        assert_eq!(chosen(&req), Some(1), "falls back to the default track");
        assert!(same_language("GER", "deu") && !same_language("eng", "fre"));
    }

    #[test]
    fn bitrate_cap_transcodes_to_matching_height_with_aac() {
        let file = info(
            "mkv",
            Some(video("hevc", 2160, false)),
            vec![audio(1, "ac3", 6, true)],
        );
        let mut req = request(chrome());
        req.max_bitrate = Some(4_000_000);
        let d = decide(&file, &req).unwrap();
        assert_eq!(d.method, Method::Transcode);
        match d.video {
            Some((
                _,
                VideoPlan::Encode {
                    height: Some(720),
                    bitrate,
                    ..
                },
            )) => assert!(bitrate <= 3_400_000 - 512_000),
            other => panic!("{other:?}"),
        }
        assert_eq!(
            d.audio,
            Some((
                1,
                AudioPlan::Aac {
                    channels: 6,
                    bitrate: 512_000
                }
            ))
        );
    }

    #[test]
    fn cap_above_the_source_changes_nothing() {
        let file = info(
            "mp4",
            Some(video("h264", 1080, false)),
            vec![audio(1, "aac", 2, true)],
        );
        let mut req = request(chrome());
        req.max_bitrate = Some(40_000_000);
        assert_eq!(decide(&file, &req).unwrap().method, Method::Direct);
    }

    #[test]
    fn a_low_cap_holds_picture_and_sound_together() {
        let file = info(
            "mkv",
            Some(video("hevc", 2160, false)),
            vec![audio(1, "eac3", 6, true)],
        );
        let mut surround = chrome();
        surround.max_audio_channels = Some(6);
        for cap in [500_000, 1_000_000, 2_000_000] {
            let mut req = request(surround.clone());
            req.max_bitrate = Some(cap);
            let d = decide(&file, &req).unwrap();
            let (
                Some((_, VideoPlan::Encode { bitrate, .. })),
                Some((
                    _,
                    AudioPlan::Aac {
                        channels: 2,
                        bitrate: sound,
                    },
                )),
            ) = (&d.video, &d.audio)
            else {
                panic!("{:?} {:?}", d.video, d.audio)
            };
            assert!(
                bitrate + sound <= cap * 9 / 10,
                "{cap}: {bitrate} + {sound}"
            );
        }
    }

    #[test]
    fn non_default_audio_track_is_remuxed() {
        let file = info(
            "mp4",
            Some(video("h264", 1080, false)),
            vec![audio(1, "aac", 2, true), audio(2, "aac", 2, false)],
        );
        let mut req = request(chrome());
        req.audio_stream = Some(2);
        let d = decide(&file, &req).unwrap();
        assert_eq!(d.method, Method::Remux);
        assert_eq!(d.audio, Some((2, AudioPlan::Copy)));
    }

    #[test]
    fn surround_is_downmixed_only_to_what_the_device_outputs() {
        let mut caps = chrome();
        caps.max_audio_channels = Some(2);
        let file = info(
            "mkv",
            Some(video("h264", 1080, false)),
            vec![audio(1, "truehd", 8, true)],
        );
        let d = decide(&file, &request(caps)).unwrap();
        assert_eq!(d.audio, Some((1, AudioPlan::Flac { channels: 2 })));
    }

    #[test]
    fn music() {
        let flac = info("flac", None, vec![audio(0, "flac", 2, true)]);
        assert_eq!(
            decide(&flac, &request(chrome())).unwrap().method,
            Method::Direct,
            "lossless music plays as is"
        );
        let mut alac = info("m4a", None, vec![audio(0, "alac", 2, true)]);
        alac.container = "m4a".into();
        let d = decide(&alac, &request(chrome())).unwrap();
        assert_eq!(
            (d.method, d.audio),
            (Method::Remux, Some((0, AudioPlan::Flac { channels: 2 }))),
            "ALAC stays lossless"
        );
    }

    #[test]
    fn device_without_hls_gets_a_clear_message() {
        let mut caps = chrome();
        caps.hls = false;
        let file = info(
            "mkv",
            Some(video("hevc", 1080, false)),
            vec![audio(1, "ac3", 6, true)],
        );
        assert!(
            decide(&file, &request(caps))
                .unwrap_err()
                .contains("converting")
        );
    }
}
