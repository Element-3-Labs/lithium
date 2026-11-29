//! Downloaded artwork: storage, and resized variants served to clients.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};

use super::Http;

/// Widths clients can get; a request is rounded up to the next one.
pub const WIDTHS: [u32; 7] = [160, 320, 480, 640, 960, 1280, 1920];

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

/// Widths rendered as soon as a poster arrives, so grids never wait for a resize.
pub const PRERENDERED: [u32; 3] = [160, 320, 640];

/// Renders the [`PRERENDERED`] variants of a stored image (best effort).
pub async fn prerender(images_dir: &Path, item_id: i64, file: &str) {
    for width in PRERENDERED {
        if let Err(e) = variant(images_dir, item_id, file, Some(width)).await {
            tracing::warn!(item_id, error = format!("{e:#}"), "cannot prerender image");
        }
    }
}

/// Path and content type of a stored image, resized to the bucket of `width` when given.
pub async fn variant(
    images_dir: &Path,
    item_id: i64,
    file: &str,
    width: Option<u32>,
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
    Ok(Some((resized, "image/jpeg")))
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
    Ok(Some((resized, "image/jpeg")))
}

/// Extracts the cover embedded in an audio file to `target` (front cover first).
/// `false` when the file has no picture.
pub fn extract_embedded(track: &Path, target: &Path) -> Result<bool> {
    use lofty::picture::PictureType;
    use lofty::prelude::TaggedFileExt;
    let file = lofty::read_from_path(track)?;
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
    use super::*;

    #[test]
    fn widths_round_up_to_buckets() {
        assert_eq!(bucket(1), 160);
        assert_eq!(bucket(300), 320);
        assert_eq!(bucket(320), 320);
        assert_eq!(bucket(5000), 1920);
    }
}
