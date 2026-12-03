//! Downloaded artwork: storage, and resized variants served to clients.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};

use super::Http;

/// Widths clients can get; a request is rounded up to the next one.
pub const WIDTHS: [u32; 10] = [48, 96, 160, 240, 320, 480, 640, 960, 1280, 1920];

/// Whether a request's `Accept` takes WebP (browsers say so for images).
pub fn wants_webp(headers: &axum::http::HeaderMap) -> bool {
    headers
        .get_all(axum::http::header::ACCEPT)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .any(|v| v.contains("image/webp"))
}

/// Whether `bytes` are a WebP image (RIFF....WEBP).
pub fn is_webp(bytes: &[u8]) -> bool {
    bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP"
}

/// Set once FFmpeg couldn't make a WebP, so the failure is logged once.
static WEBP_FAILED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// `jpeg` re-encoded as WebP by FFmpeg; None (logged once) when it can't, e.g. a build
/// without libwebp: the JPEG is sent instead.
pub async fn webp_bytes(ffmpeg: &Path, jpeg: &[u8]) -> Option<Vec<u8>> {
    use tokio::io::AsyncWriteExt;
    let made = async {
        let mut child = tokio::process::Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-v",
                "error",
                "-f",
                "jpeg_pipe",
                "-i",
                "pipe:0",
            ])
            .args(["-c:v", "libwebp", "-quality", "75", "-f", "webp", "pipe:1"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        let mut stdin = child.stdin.take().context("no stdin")?;
        let input = jpeg.to_vec();
        let writer = tokio::spawn(async move { stdin.write_all(&input).await });
        let output =
            tokio::time::timeout(std::time::Duration::from_secs(20), child.wait_with_output())
                .await
                .context("ffmpeg took too long")??;
        writer.await??;
        anyhow::ensure!(
            output.status.success() && !output.stdout.is_empty(),
            "ffmpeg: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
        Ok::<_, anyhow::Error>(output.stdout)
    }
    .await;
    match made {
        Ok(bytes) => Some(bytes),
        Err(e) => {
            if !WEBP_FAILED.swap(true, std::sync::atomic::Ordering::Relaxed) {
                tracing::warn!(
                    error = format!("{e:#}"),
                    "cannot make WebP images; sending JPEG"
                );
            }
            None
        }
    }
}

/// The WebP twin of a resized JPEG, made once next to it; else the JPEG.
async fn maybe_webp(jpeg: PathBuf, webp: Option<&Path>) -> Result<(PathBuf, &'static str)> {
    let Some(ffmpeg) = webp else {
        return Ok((jpeg, "image/jpeg"));
    };
    let target = jpeg.with_extension("webp");
    if tokio::fs::try_exists(&target).await? {
        return Ok((target, "image/webp"));
    }
    let Some(bytes) = webp_bytes(ffmpeg, &tokio::fs::read(&jpeg).await?).await else {
        return Ok((jpeg, "image/jpeg"));
    };
    let tmp = target.with_extension("webp.tmp");
    tokio::fs::write(&tmp, bytes).await?;
    tokio::fs::rename(&tmp, &target).await?;
    Ok((target, "image/webp"))
}

/// The bucket for a requested width.
pub fn bucket(width: u32) -> u32 {
    WIDTHS
        .into_iter()
        .find(|w| *w >= width)
        .unwrap_or(WIDTHS[WIDTHS.len() - 1])
}

/// Removes an item's stored `kind` image and its resized variants from the cache.
pub async fn clear(images_dir: &Path, item_id: i64, kind: &str) -> Result<()> {
    let dir = item_dir(images_dir, item_id);
    if let Ok(mut entries) = tokio::fs::read_dir(&dir).await {
        while let Some(entry) = entries.next_entry().await? {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with(&format!("{kind}.")) || name.starts_with(&format!("{kind}_w")) {
                tokio::fs::remove_file(entry.path()).await?;
            }
        }
    }
    Ok(())
}

pub fn item_dir(images_dir: &Path, item_id: i64) -> PathBuf {
    images_dir.join(item_id.to_string())
}

/// Replaces the `kind` image of an item with the one at `url`. Returns the stored file name.
pub async fn download(
    http: &Http,
    images_dir: &Path,
    item_id: i64,
    kind: &str,
    url: Option<&str>,
) -> Result<Option<String>> {
    let dir = item_dir(images_dir, item_id);
    if let Ok(mut entries) = tokio::fs::read_dir(&dir).await {
        while let Some(entry) = entries.next_entry().await? {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with(&format!("{kind}.")) || name.starts_with(&format!("{kind}_w")) {
                tokio::fs::remove_file(entry.path()).await?;
            }
        }
    }
    let Some(url) = url else { return Ok(None) };

    let response = http.client.get(url).send().await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let response = response
        .error_for_status()
        .context("image download failed")?;
    let extension = match response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
    {
        Some("image/png") => "png",
        Some("image/webp") => "webp",
        _ => "jpg",
    };
    let bytes = response.bytes().await?;
    tokio::fs::create_dir_all(&dir).await?;
    let file = format!("{kind}.{extension}");
    tokio::fs::write(dir.join(&file), &bytes).await?;
    Ok(Some(file))
}

/// Frames made at the same time: the first look at a long season asks for many.
static FRAMES: std::sync::LazyLock<tokio::sync::Semaphore> =
    std::sync::LazyLock::new(|| tokio::sync::Semaphore::new(2));

/// Makes `name` in `dir`: a JPEG frame of `input` about 20% into it (at most 1280 pixels wide).
/// `false` when the file has no frame to give; that is remembered until the file changes (a
/// changed file gets a new name). An error (FFmpeg missing) is not remembered.
pub async fn frame(
    ffmpeg: &Path,
    dir: &Path,
    name: &str,
    input: &Path,
    duration: Option<f64>,
) -> Result<bool> {
    let target = dir.join(name);
    let failed = target.with_extension("failed");
    let done = |target: &Path, failed: &Path| {
        if target.exists() {
            Some(true)
        } else if failed.exists() {
            Some(false)
        } else {
            None
        }
    };
    if let Some(made) = done(&target, &failed) {
        return Ok(made);
    }
    let _permit = FRAMES.acquire().await?;
    // Another request may have made it while this one waited.
    if let Some(made) = done(&target, &failed) {
        return Ok(made);
    }
    tokio::fs::create_dir_all(dir).await?;
    // Frames of the file this item had before.
    let mut entries = tokio::fs::read_dir(dir).await?;
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_name().to_string_lossy().starts_with("frame-") {
            tokio::fs::remove_file(entry.path()).await?;
        }
    }
    let at = duration
        .filter(|d| d.is_finite() && *d > 0.0)
        .unwrap_or(0.0)
        * 0.2;
    let partial = dir.join("frame.partial.jpg");
    let run = tokio::process::Command::new(ffmpeg)
        .args(["-hide_banner", "-v", "error", "-nostdin", "-ss"])
        .arg(format!("{at:.3}"))
        .arg("-i")
        .arg(input)
        // `V`: the picture, not an attached cover.
        .args([
            "-map",
            "0:V:0",
            "-frames:v",
            "1",
            "-vf",
            "scale='min(1280,iw)':-2",
            "-q:v",
            "3",
            "-y",
        ])
        .arg(&partial)
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(std::time::Duration::from_secs(30), run)
        .await
        .context("ffmpeg took too long")?
        .context("cannot run ffmpeg")?;
    let made = output.status.success()
        && tokio::fs::metadata(&partial)
            .await
            .is_ok_and(|m| m.len() > 0);
    if made {
        tokio::fs::rename(&partial, &target).await?;
    } else {
        tracing::debug!(
            input = %input.display(),
            stderr = %String::from_utf8_lossy(&output.stderr).trim(),
            "no frame"
        );
        let _ = tokio::fs::remove_file(&partial).await;
        tokio::fs::write(&failed, b"").await?;
    }
    Ok(made)
}

/// Widths rendered as soon as a poster arrives, so grids never wait for a resize.
pub const PRERENDERED: [u32; 3] = [160, 320, 640];

/// Renders the [`PRERENDERED`] variants of a stored image (best effort).
pub async fn prerender(images_dir: &Path, item_id: i64, file: &str) {
    for width in PRERENDERED {
        if let Err(e) = variant(images_dir, item_id, file, Some(width), None).await {
            tracing::warn!(item_id, error = format!("{e:#}"), "cannot prerender image");
        }
    }
}

/// Path and content type of a stored image, resized to the bucket of `width` when given;
/// as WebP when `webp` (FFmpeg's path) is given.
pub async fn variant(
    images_dir: &Path,
    item_id: i64,
    file: &str,
    width: Option<u32>,
    webp: Option<&Path>,
) -> Result<Option<(PathBuf, &'static str)>> {
    let original = item_dir(images_dir, item_id).join(file);
    if !tokio::fs::try_exists(&original).await? {
        return Ok(None);
    }
    let Some(width) = width else {
        let content_type = match original.extension().and_then(|e| e.to_str()) {
            Some("png") => "image/png",
            Some("webp") => "image/webp",
            _ => "image/jpeg",
        };
        return Ok(Some((original, content_type)));
    };

    let width = bucket(width);
    let stem = file.split('.').next().unwrap_or(file);
    let resized = original.with_file_name(format!("{stem}_w{width}.jpg"));
    if !tokio::fs::try_exists(&resized).await? {
        let target = resized.clone();
        tokio::task::spawn_blocking(move || resize(&original, &target, width)).await??;
    }
    maybe_webp(resized, webp).await.map(Some)
}

/// Content type from a file extension.
pub fn content_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    }
}

/// An image from the owner's folders, resized into the server cache (`cache_dir`) when
/// `width` is given. The source is only ever read. `version` (its mtime) keys the variants,
/// so a replaced file gets new ones.
pub async fn local_variant(
    cache_dir: &Path,
    source: &Path,
    label: &str,
    version: i64,
    width: Option<u32>,
    webp: Option<&Path>,
) -> Result<Option<(PathBuf, &'static str)>> {
    if !tokio::fs::try_exists(source).await? {
        return Ok(None);
    }
    let Some(width) = width else {
        return Ok(Some((source.to_path_buf(), content_type(source))));
    };
    let width = bucket(width);
    let resized = cache_dir.join(format!("{label}-{version}_w{width}.jpg"));
    if !tokio::fs::try_exists(&resized).await? {
        tokio::fs::create_dir_all(cache_dir).await?;
        let (source, target) = (source.to_path_buf(), resized.clone());
        tokio::task::spawn_blocking(move || resize(&source, &target, width)).await??;
    }
    maybe_webp(resized, webp).await.map(Some)
}

/// Extracts the cover embedded in an audio file to `target` (front cover first).
/// `false` when the file has no picture.
pub fn extract_embedded(fs: &crate::share::Blocking, track: &Path, target: &Path) -> Result<bool> {
    use lofty::picture::PictureType;
    use lofty::prelude::TaggedFileExt;
    let file = lofty::probe::Probe::new(std::io::BufReader::new(fs.open(track)?))
        .guess_file_type()?
        .read()?;
    let pictures: Vec<_> = file.tags().iter().flat_map(|t| t.pictures()).collect();
    let Some(picture) = pictures
        .iter()
        .find(|p| p.pic_type() == PictureType::CoverFront)
        .or(pictures.first())
    else {
        return Ok(false);
    };
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = target.with_extension("tmp");
    std::fs::write(&tmp, picture.data())?;
    std::fs::rename(&tmp, target)?;
    Ok(true)
}

/// Decodes by content, not extension: extracted album art has none, and local files can be
/// mislabelled (a PNG named `poster.jpg`).
pub fn decode(path: &Path) -> Result<image::DynamicImage> {
    image::ImageReader::open(path)
        .and_then(|reader| reader.with_guessed_format())
        .map_err(anyhow::Error::from)
        .and_then(|reader| Ok(reader.decode()?))
        .with_context(|| format!("cannot decode {}", path.display()))
}

/// Writes a JPEG at most `width` pixels wide (never upscaled).
fn resize(original: &Path, target: &Path, width: u32) -> Result<()> {
    let image = decode(original)?;
    let image = if image.width() > width {
        let height =
            (u64::from(image.height()) * u64::from(width) / u64::from(image.width())).max(1) as u32;
        image.resize_exact(width, height, image::imageops::FilterType::CatmullRom)
    } else {
        image
    };
    let tmp = target.with_extension("tmp");
    let mut out = std::io::BufWriter::new(std::fs::File::create(&tmp)?);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85)
        .encode_image(&image.to_rgb8())?;
    drop(out);
    std::fs::rename(&tmp, target)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn widths_round_up_to_a_bucket() {
        assert_eq!(super::bucket(1), 48);
        assert_eq!(super::bucket(90), 96);
        assert_eq!(super::bucket(97), 160);
        assert_eq!(super::bucket(200), 240);
        assert_eq!(super::bucket(320), 320);
        assert_eq!(super::bucket(5000), 1920);
    }

    #[test]
    fn webp_is_told_by_its_header() {
        assert!(super::is_webp(b"RIFF\0\0\0\0WEBPVP8 "));
        assert!(!super::is_webp(b"\xff\xd8\xff\xe0\0\0JFIF\0\0\0"));
    }

    #[test]
    fn accept_header_decides_webp() {
        let mut headers = axum::http::HeaderMap::new();
        assert!(!super::wants_webp(&headers));
        headers.insert("accept", "image/webp,*/*".parse().unwrap());
        assert!(super::wants_webp(&headers));
    }
}
