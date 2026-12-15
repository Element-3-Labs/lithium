//! Keeping titles on a device: what a title or playlist kept offline holds (its manifest), with
//! links the device downloads and resumes, and the metadata it shows without the server.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{Playable, PlayableQuery, item_select_with, visible_item};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::item_visible;
use crate::media::MediaInfo;
use crate::playback::decide::{self, Capabilities, Method, PlaybackRequest};
use crate::playback::offline::{self as copies, Copy};

/// The quality a device keeps videos in.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, ToSchema)]
pub enum Quality {
    /// The library's file as it is.
    #[default]
    #[serde(rename = "original")]
    Original,
    #[serde(rename = "1080p")]
    P1080,
    #[serde(rename = "720p")]
    P720,
}

/// Which subtitles a kept video keeps.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Subtitles {
    #[default]
    None,
    /// Forced subtitles (foreign lines) of the kept audio languages.
    Forced,
    /// The `subtitle_languages`.
    Chosen,
}

/// What a device asks to keep.
#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct OfflineRequest {
    #[serde(default)]
    pub quality: Quality,
    /// Videos: the audio languages to keep (ISO 639-2), the first playing by default. Empty: the
    /// person's language, else the file's default track (one track).
    #[serde(default)]
    pub audio_languages: Vec<String>,
    #[serde(default)]
    pub subtitles: Subtitles,
    /// With `subtitles: chosen`: the languages kept.
    #[serde(default)]
    pub subtitle_languages: Vec<String>,
    /// Shows and seasons: only the next this many unwatched episodes (all when absent or 0).
    pub keep: Option<i64>,
    /// What the device's player plays: files it can't play as they are get a copy made for it.
    /// Without, the original files (a player that plays anything, like Android's).
    pub capabilities: Option<Capabilities>,
}

/// One title to keep: a movie, episode, track or video.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineLeaf {
    /// Its metadata (with its album and artist), shown without the server.
    #[serde(flatten)]
    pub item: Playable,
    pub file_id: i64,
    /// Bytes to download.
    pub size: i64,
    /// Changes when the file or the quality does: the device downloads it again.
    pub version: String,
    /// Downloads the file, resuming by byte ranges, for 24 hours without other sign-in. Absent
    /// while its copy is being made (`preparing`) or when it failed (`failed`).
    pub url: Option<String>,
    /// Its copy is being made: how far (0–1). Ask again for the manifest to follow it.
    pub preparing: Option<f64>,
    /// Its copy couldn't be made: why.
    pub failed: Option<String>,
    /// Videos: the audio tracks in the file the device keeps, in its order (the first plays by
    /// default).
    pub audio_tracks: Vec<OfflineTrack>,
    /// Subtitles kept next to it, as WebVTT files. Absent links while they're prepared.
    pub subtitles: Vec<OfflineSubtitle>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct OfflineTrack {
    pub language: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct OfflineSubtitle {
    pub language: Option<String>,
    pub title: Option<String>,
    pub forced: bool,
    /// Downloads the WebVTT file (like the leaf's `url`).
    pub url: String,
    pub size: i64,
}

/// What a title or playlist kept offline holds, in its order.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineManifest {
    pub leaves: Vec<OfflineLeaf>,
}

const ALBUM_COLUMNS: &str =
    ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id";

/// The titles to keep for item `id` (itself, or the movies, episodes, tracks and videos under
/// it), as `Playable` rows in their order.
async fn leaves_of(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<Vec<Playable>, ApiError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ALBUM_COLUMNS,
        &format!(
            "LEFT JOIN items pp ON pp.id = i.parent_id
             LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE i.id IN (WITH RECURSIVE tree(id) AS (
                     SELECT ?2 UNION ALL SELECT c.id FROM items c JOIN tree t ON c.parent_id = t.id)
                   SELECT id FROM tree)
               AND i.kind IN ('movie', 'episode', 'track', 'video') AND {}
             ORDER BY coalesce(pp.index_number, 0), pp.sort_title, coalesce(i.index_number, 0), i.sort_title",
            item_visible("i", current)
        ),
    )))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?)
}

/// What the device downloads for file `file_id` (of `path`): the file itself, or a copy it can
/// play (made once, shared), when it gave its capabilities.
enum Source {
    File,
    Copy(Copy),
}

/// What a video keeps of a file, by the request's choice: audio streams (the first plays by
/// default; empty: the decision's one), text subtitles, and an image subtitle burned in.
#[derive(Debug, Default, PartialEq)]
struct Picked {
    audio: Vec<i64>,
    text: Vec<KeptText>,
    burn: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
enum KeptText {
    /// An embedded subtitle stream.
    Embedded(i64),
    /// The n-th subtitle file next to the video.
    External(usize),
}

/// A subtitle that could be kept: embedded or next to the file.
struct Candidate<'a> {
    text: KeptText,
    language: Option<&'a str>,
    forced: bool,
    image: Option<i64>,
}

fn candidates<'a>(
    info: &'a MediaInfo,
    external: &'a [crate::subtitles::External],
) -> Vec<Candidate<'a>> {
    let embedded = info.subtitles.iter().map(|s| Candidate {
        text: KeptText::Embedded(s.index),
        language: s.language.as_deref(),
        forced: s.forced,
        image: decide::is_image_subtitle(&s.codec).then_some(s.index),
    });
    let beside = external.iter().enumerate().map(|(n, e)| Candidate {
        text: KeptText::External(n),
        language: e.language.as_deref(),
        forced: e.forced,
        image: None,
    });
    embedded.chain(beside).collect()
}

fn pick(
    info: &MediaInfo,
    external: &[crate::subtitles::External],
    request: &OfflineRequest,
) -> Picked {
    let speaks = |language: Option<&str>, wanted: &str| {
        language.is_some_and(|l| decide::same_language(l, wanted))
    };
    let mut picked = Picked::default();
    for wanted in &request.audio_languages {
        if let Some(a) = info
            .audio
            .iter()
            .find(|a| speaks(a.language.as_deref(), wanted))
            && !picked.audio.contains(&a.index)
        {
            picked.audio.push(a.index);
        }
    }
    let all = candidates(info, external);
    // Per language: its first text subtitle, else an image one burned in (one at most).
    let mut keep = |matching: Vec<&Candidate>| {
        if let Some(text) = matching.iter().find(|c| c.image.is_none()) {
            if !picked.text.contains(&text.text) {
                picked.text.push(text.text.clone());
            }
        } else if let Some(image) = matching.first().and_then(|c| c.image) {
            picked.burn.get_or_insert(image);
        }
    };
    match request.subtitles {
        Subtitles::None => {}
        Subtitles::Forced => {
            // The forced lines of the language that plays (any forced track when it isn't known).
            let first = request.audio_languages.first().map(String::as_str);
            keep(
                all.iter()
                    .filter(|c| {
                        c.forced
                            && first.is_none_or(|w| {
                                c.language.is_none_or(|l| decide::same_language(l, w))
                            })
                    })
                    .collect(),
            );
        }
        Subtitles::Chosen => {
            for wanted in &request.subtitle_languages {
                let mut matching: Vec<&Candidate> =
                    all.iter().filter(|c| speaks(c.language, wanted)).collect();
                // Full subtitles before forced ones.
                matching.sort_by_key(|c| c.forced);
                keep(matching);
            }
        }
    }
    picked
}

/// What the device gets for a video file (`info`), by the choice in `picked`.
async fn source(
    state: &AppState,
    current: &CurrentUser,
    (file, info): (&crate::api::files::File, &MediaInfo),
    picked: &Picked,
    (file_id, modified): (i64, i64),
    request: &OfflineRequest,
    label: crate::playback::offline::Label,
) -> Result<Source, ApiError> {
    let Some(capabilities) = &request.capabilities else {
        return Ok(Source::File);
    };
    let mut capabilities = capabilities.clone();
    // The copy is an MP4 file whatever HLS the device plays: the decision only plans streams.
    capabilities.hls = true;
    let (height, bitrate) = match request.quality {
        Quality::Original => (None, None),
        Quality::P1080 => (Some(1080), Some(8_000_000)),
        Quality::P720 => (Some(720), Some(4_000_000)),
    };
    if let Some(height) = height {
        capabilities.max_height = Some(capabilities.max_height.map_or(height, |h| h.min(height)));
    }
    let playback = PlaybackRequest {
        capabilities: capabilities.clone(),
        max_bitrate: bitrate,
        audio_stream: picked.audio.first().copied(),
        subtitle_stream: picked.burn,
        preferred_audio_language: current.user.audio_language.clone(),
        ..PlaybackRequest::default()
    };
    let decision = match decide::decide(info, &playback) {
        Ok(decision) => decision,
        Err(reason) => return Ok(Source::Copy(Copy::Failed(reason))),
    };
    let extra: Vec<(i64, decide::AudioPlan)> = picked
        .audio
        .iter()
        .skip(1)
        .filter_map(|&index| info.audio.iter().find(|a| a.index == index))
        .map(|a| (a.index, decide::offline_audio(a, &capabilities)))
        .collect();
    // The file as it is: the device plays it, and it holds just the audio asked for.
    let every_track = picked.audio.is_empty() || picked.audio.len() == info.audio.len();
    if decision.method == Method::Direct && every_track {
        return Ok(Source::File);
    }
    let path = file.path.to_string_lossy().into_owned();
    let input = state.shares.input(&path);
    let encoders = state.transcoder.encoders().await.clone();
    let plan = format!("{}{extra:?}", quality_name(request.quality));
    let key = copies::key(file_id, modified, &decision, &plan);
    Ok(Source::Copy(state.offline_copies.get_or_start(
        &key,
        &state.transcoder.ffmpeg,
        |out| {
            crate::playback::command::mp4_args(
                std::path::Path::new(&input),
                &decision,
                &extra,
                &encoders,
                out,
            )
        },
        info.duration,
        label,
    )))
}

fn quality_name(quality: Quality) -> &'static str {
    match quality {
        Quality::Original => "original",
        Quality::P1080 => "1080p",
        Quality::P720 => "720p",
    }
}

/// The manifest of `rows`: those the person may download, with their first file (or its copy)
/// and a link.
async fn manifest(
    state: &AppState,
    current: &CurrentUser,
    rows: Vec<Playable>,
    request: &OfflineRequest,
) -> Result<OfflineManifest, ApiError> {
    crate::parental::may_play_now(&current.user)?;
    let mut leaves = Vec::new();
    for row in rows.into_iter().filter(|r| r.item.can_download) {
        // The title page's choice: the first file by path.
        let file: Option<(i64, String, i64, i64)> = sqlx::query_as(
            "SELECT id, path, size, modified_at FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1",
        )
        .bind(row.item.id)
        .fetch_optional(&state.db)
        .await?;
        let Some((file_id, path, size, modified)) = file else {
            continue;
        };
        let name = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_owned();
        let label = crate::playback::offline::Label {
            title: row.item.title.clone(),
            by: current.user.display_name.clone(),
        };
        let track = row.item.kind == crate::library::ItemKind::Track;
        let mut leaf = OfflineLeaf {
            item: row,
            file_id,
            size,
            version: format!(
                "{file_id}-{modified}-{size}-{}",
                quality_name(request.quality)
            ),
            url: None,
            preparing: None,
            failed: None,
            audio_tracks: Vec::new(),
            subtitles: Vec::new(),
        };
        // Music is kept as its original file (the FLAC as it is), never converted: the app's
        // local server hands it to the player as this server would.
        // Nothing to choose and a player that plays anything: the file as it is, unread.
        let as_is = request.capabilities.is_none()
            && request.audio_languages.is_empty()
            && request.subtitles == Subtitles::None;
        let source = if track || as_is {
            Source::File
        } else {
            let file = crate::api::files::visible_file(state, current, file_id).await?;
            let info = crate::api::files::media_info(state, file_id, &file).await?;
            let external = crate::subtitles::external(
                &state.db,
                &crate::share::Blocking::new(&state.shares),
                file_id,
                &file.path,
            )
            .await
            .unwrap_or_default();
            let picked = pick(&info, &external, request);
            // Another choice of audio or burned subtitles is another file on the device.
            if !picked.audio.is_empty() || picked.burn.is_some() {
                leaf.version
                    .push_str(&format!("-a{:?}-b{:?}", picked.audio, picked.burn));
            }
            let source = source(
                state,
                current,
                (&file, &info),
                &picked,
                (file_id, modified),
                request,
                label,
            )
            .await?;
            leaf.audio_tracks = match &source {
                Source::File => info.audio.iter().collect::<Vec<_>>(),
                Source::Copy(_) if picked.audio.is_empty() => {
                    // The decision's one track.
                    info.audio.iter().take(1).collect()
                }
                Source::Copy(_) => picked
                    .audio
                    .iter()
                    .filter_map(|&i| info.audio.iter().find(|a| a.index == i))
                    .collect(),
            }
            .into_iter()
            .map(|a| OfflineTrack {
                language: a.language.clone(),
                title: a.title.clone(),
            })
            .collect();
            let stem = name
                .rsplit_once('.')
                .map_or(name.as_str(), |(stem, _)| stem);
            let mut pending = false;
            for kept in &picked.text {
                let (key, input, stream, language, title, forced) = match kept {
                    KeptText::Embedded(index) => {
                        let Some(s) = info.subtitles.iter().find(|s| s.index == *index) else {
                            continue;
                        };
                        (
                            format!("{file_id}-{size}-{modified}-{index}"),
                            file.path.clone(),
                            *index,
                            s.language.clone(),
                            s.title.clone(),
                            s.forced,
                        )
                    }
                    KeptText::External(n) => {
                        let e = &external[*n];
                        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
                        for byte in e.path.to_string_lossy().bytes() {
                            hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
                        }
                        (
                            format!("{file_id}-{size}-{modified}-x{hash:016x}"),
                            e.path.clone(),
                            0,
                            e.language.clone(),
                            None,
                            e.forced,
                        )
                    }
                };
                match crate::api::stream::kept_vtt(state, key, &input, stream) {
                    crate::api::stream::KeptVtt::Ready(vtt) => {
                        let size = std::fs::metadata(&vtt).map_or(0, |m| m.len() as i64);
                        let named = language.clone().unwrap_or_else(|| "und".into());
                        leaf.subtitles.push(OfflineSubtitle {
                            url: link(
                                state,
                                format!("{stem}.{named}.vtt"),
                                vtt.to_string_lossy().into_owned(),
                            ),
                            language,
                            title,
                            forced,
                            size,
                        });
                    }
                    crate::api::stream::KeptVtt::Pending => pending = true,
                    crate::api::stream::KeptVtt::Failed => {}
                }
            }
            // Subtitles still being pulled out: the leaf waits for them (ask again).
            if pending && !matches!(source, Source::Copy(Copy::Failed(_))) {
                leaf.preparing = Some(match source {
                    Source::Copy(Copy::Preparing(progress)) => progress,
                    _ => 0.99,
                });
                leaves.push(leaf);
                continue;
            }
            source
        };
        match source {
            Source::File => leaf.url = Some(link(state, name, path)),
            Source::Copy(Copy::Ready(copy, copy_size)) => {
                leaf.size = copy_size;
                let stem = name
                    .rsplit_once('.')
                    .map_or(name.as_str(), |(stem, _)| stem);
                leaf.url = Some(link(
                    state,
                    format!("{stem}.mp4"),
                    copy.to_string_lossy().into_owned(),
                ));
            }
            Source::Copy(Copy::Preparing(progress)) => leaf.preparing = Some(progress),
            Source::Copy(Copy::Failed(reason)) => leaf.failed = Some(reason),
        }
        leaves.push(leaf);
    }
    Ok(OfflineManifest { leaves })
}

fn link(state: &AppState, name: String, path: String) -> String {
    format!(
        "/api/v1/download/{}",
        state.media_downloads.offline(name, path)
    )
}

fn downloads_allowed(current: &CurrentUser) -> Result<(), ApiError> {
    if current.user.can_download {
        Ok(())
    } else {
        Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "Downloads are off for you on this server.".into(),
        ))
    }
}

/// What a title kept offline holds: itself, or a show's episodes (the next `keep` unwatched),
/// a season's, an artist's or an album's tracks, that the caller may download.
#[utoipa::path(post, path = "/offline/items/{id}", operation_id = "offline_item", tag = "offline",
    params(("id" = i64, Path, description = "Item id")),
    request_body = OfflineRequest,
    responses((status = 200, body = OfflineManifest), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn item(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(request): ApiJson<OfflineRequest>,
) -> Result<Json<OfflineManifest>, ApiError> {
    let rows = kept_rows(&state, &current, id, &request).await?;
    Ok(Json(manifest(&state, &current, rows, &request).await?))
}

/// The titles item `id` keeps for `request` (a show's next `keep` unwatched episodes).
async fn kept_rows(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    request: &OfflineRequest,
) -> Result<Vec<Playable>, ApiError> {
    downloads_allowed(current)?;
    visible_item(state, current, id).await?;
    let mut rows = leaves_of(state, current, id).await?;
    if let Some(keep) = request.keep.filter(|&n| n > 0) {
        // Only the next unwatched episodes; other kinds are kept whole.
        let mut kept = 0;
        rows.retain(|r| {
            if r.item.kind != crate::library::ItemKind::Episode {
                return true;
            }
            let next = !r.item.watched && kept < keep;
            kept += i64::from(next);
            next
        });
    }
    Ok(rows)
}

/// What keeping a video offline can choose: its audio languages and subtitles across the files
/// it keeps, with sizes (estimates) for the dialog.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineChoices {
    /// Videos the choice applies to.
    pub titles: i64,
    /// Bytes of their pictures at the same quality as the server.
    pub video_bytes: i64,
    /// Audio languages, the most common first.
    pub audio: Vec<ChoiceAudio>,
    pub subtitles: Vec<ChoiceSubtitle>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ChoiceAudio {
    pub language: Option<String>,
    /// e.g. `DTS-HD MA 5.1`, of its first file.
    pub format: String,
    /// The device can't play it: it's converted to AAC.
    pub converted: bool,
    /// Bytes across the files, kept as the device gets it.
    pub bytes: i64,
    /// Files that have it.
    pub titles: i64,
    /// The files' default track.
    pub default: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ChoiceSubtitle {
    pub language: Option<String>,
    pub forced: bool,
    /// Only as pictures (PGS, DVD): keeping it burns it into the video.
    pub image: bool,
}

/// About how many bits a second an audio track takes.
fn audio_rate(codec: &str, profile: Option<&str>, channels: i64) -> i64 {
    let per = |k: i64| k * 1000;
    match codec {
        "truehd" => per(4000),
        "dts" if profile.is_some_and(|p| p.contains("MA")) => per(3000),
        "dts" => per(1500),
        "flac" | "alac" => per(900) * channels / 2,
        "eac3" => per(768),
        "ac3" => per(640),
        "opus" | "vorbis" => per(128) * channels.max(2) / 2,
        c if c.starts_with("pcm") => per(768) * channels,
        _ => per(192) * channels.max(2) / 2,
    }
}

/// The audio languages and subtitles item `id`'s videos have, to choose what to keep.
#[utoipa::path(post, path = "/offline/items/{id}/choices", operation_id = "offline_choices", tag = "offline",
    params(("id" = i64, Path, description = "Item id")),
    request_body = OfflineRequest,
    responses((status = 200, body = OfflineChoices), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn choices(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(request): ApiJson<OfflineRequest>,
) -> Result<Json<OfflineChoices>, ApiError> {
    let rows = kept_rows(&state, &current, id, &request).await?;
    let mut out = OfflineChoices {
        titles: 0,
        video_bytes: 0,
        audio: Vec::new(),
        subtitles: Vec::new(),
    };
    let same = |a: &Option<String>, b: &Option<String>| match (a, b) {
        (Some(a), Some(b)) => decide::same_language(a, b),
        (None, None) => true,
        _ => false,
    };
    for row in rows
        .iter()
        .filter(|r| r.item.can_download && r.item.kind != crate::library::ItemKind::Track)
    {
        let file: Option<(i64, i64)> = sqlx::query_as(
            "SELECT id, size FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1",
        )
        .bind(row.item.id)
        .fetch_optional(&state.db)
        .await?;
        let Some((file_id, size)) = file else {
            continue;
        };
        let file = crate::api::files::visible_file(&state, &current, file_id).await?;
        let Ok(info) = crate::api::files::media_info(&state, file_id, &file).await else {
            continue;
        };
        let external = crate::subtitles::external(
            &state.db,
            &crate::share::Blocking::new(&state.shares),
            file_id,
            &file.path,
        )
        .await
        .unwrap_or_default();
        out.titles += 1;
        let seconds = info.duration.unwrap_or(0.0) as i64;
        let mut audio_bytes = 0;
        for a in &info.audio {
            let channels = a.channels.unwrap_or(2);
            let bytes = audio_rate(&a.codec, a.profile.as_deref(), channels) * seconds / 8;
            audio_bytes += bytes;
            let plan = request
                .capabilities
                .as_ref()
                .map(|caps| decide::offline_audio(a, caps));
            let converted = matches!(plan, Some(decide::AudioPlan::Aac { .. }));
            let kept = match plan {
                Some(decide::AudioPlan::Aac { bitrate, .. }) => bitrate * seconds / 8,
                _ => bytes,
            };
            match out
                .audio
                .iter_mut()
                .find(|c| same(&c.language, &a.language))
            {
                Some(choice) => {
                    choice.bytes += kept;
                    choice.titles += 1;
                    choice.converted |= converted;
                    choice.default |= a.default;
                }
                None => out.audio.push(ChoiceAudio {
                    language: a.language.clone(),
                    format: [
                        // The profile names the format for DTS, TrueHD and E-AC-3 (Atmos); else the codec.
                        Some(match &a.profile {
                            Some(p) if matches!(a.codec.as_str(), "dts" | "truehd" | "eac3") => {
                                p.clone()
                            }
                            _ => decide::codec_name(&a.codec),
                        }),
                        Some(match channels {
                            1 => "Mono".into(),
                            2 => "Stereo".into(),
                            6 => "5.1".into(),
                            8 => "7.1".into(),
                            n => format!("{n} ch"),
                        }),
                    ]
                    .into_iter()
                    .flatten()
                    .collect::<Vec<_>>()
                    .join(" "),
                    converted,
                    bytes: kept,
                    titles: 1,
                    default: a.default,
                }),
            }
        }
        out.video_bytes += (size - audio_bytes).max(0);
        for c in candidates(&info, &external) {
            let language = c.language.map(str::to_owned);
            match out
                .subtitles
                .iter_mut()
                .find(|s| s.forced == c.forced && same(&s.language, &language))
            {
                Some(choice) => choice.image &= c.image.is_some(),
                None => out.subtitles.push(ChoiceSubtitle {
                    language,
                    forced: c.forced,
                    image: c.image.is_some(),
                }),
            }
        }
    }
    out.audio
        .sort_by_key(|a| std::cmp::Reverse((a.titles, a.default)));
    Ok(Json(out))
}

/// What a playlist kept offline holds: its titles the caller may download, in its order.
#[utoipa::path(post, path = "/offline/playlists/{id}", operation_id = "offline_playlist", tag = "offline",
    params(("id" = i64, Path, description = "Playlist id")),
    request_body = OfflineRequest,
    responses((status = 200, body = OfflineManifest), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn playlist(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(request): ApiJson<OfflineRequest>,
) -> Result<Json<OfflineManifest>, ApiError> {
    downloads_allowed(&current)?;
    let Json(rows) = crate::api::playlists::playable(
        State(state.clone()),
        current.clone(),
        ApiPath(id),
        ApiQuery(PlayableQuery { shuffle: false }),
    )
    .await?;
    Ok(Json(manifest(&state, &current, rows, &request).await?))
}
