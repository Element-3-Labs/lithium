//! FFmpeg and ffprobe come with Lithium. The server uses, in order: the ones configured, the
//! ones bundled next to its own executable (the desktop app and server releases ship them), the
//! ones it downloaded into its data folder, then the system's. When none works, it downloads
//! Lithium's LGPL build for its platform once, checked against the SHA-256 pinned below.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use sha2::{Digest, Sha256};

/// The FFmpeg version Lithium ships (scripts/ffmpeg/build.sh), then Lithium's build of it: a new
/// build is a new release, so servers already out keep finding the files they pinned.
pub const VERSION: &str = "9.1-2";

/// The platform this server was built for (a Rust target triple).
const TARGET: &str = env!("LITHIUM_TARGET");

/// Where Lithium's FFmpeg builds are published; `LITHIUM_FFMPEG_DOWNLOADS` points elsewhere (a
/// mirror).
const DOWNLOADS: &str = "https://github.com/Element-3-Labs/lithium/releases/download/ffmpeg-9.1-2";

/// Lithium's builds and their SHA-256s (`<sha256>  <file>` lines): only these are downloaded.
const PINNED: &str = include_str!("../ffmpeg.sha256");

/// The pinned SHA-256 of release file `file`, if Lithium has it.
pub(crate) fn pinned<'a>(sums: &'a str, file: &str) -> Option<&'a str> {
    sums.lines()
        .filter(|line| !line.starts_with('#'))
        .find_map(|line| {
            line.split_once("  ")
                .filter(|(_, name)| *name == file)
                .map(|(sum, _)| sum)
        })
}

/// The largest download accepted (a build is about 10 MB compressed).
const MOST: u64 = 200 * 1024 * 1024;

fn file_name(program: &str) -> String {
    if cfg!(windows) {
        format!("{program}.exe")
    } else {
        program.to_owned()
    }
}

/// Where downloaded builds go.
fn downloaded_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("tools").join(format!("ffmpeg-{VERSION}"))
}

/// The program to run for `program` (`ffmpeg` or `ffprobe`): the one configured, else bundled
/// next to the server, else downloaded, else the bare name (the system's PATH).
pub fn locate(program: &str, configured: Option<PathBuf>, data_dir: &Path) -> PathBuf {
    if let Some(path) = configured {
        return path;
    }
    let file = file_name(program);
    let beside = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join(&file)));
    [beside, Some(downloaded_dir(data_dir).join(&file))]
        .into_iter()
        .flatten()
        .find(|path| path.is_file())
        .unwrap_or_else(|| PathBuf::from(program))
}

/// Whether `program -version` runs.
pub async fn works(program: &Path) -> bool {
    let run = tokio::process::Command::new(program)
        .arg("-version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .status();
    matches!(tokio::time::timeout(Duration::from_secs(10), run).await, Ok(Ok(status)) if status.success())
}

/// Makes sure FFmpeg and ffprobe run: when the system's are missing (nothing configured,
/// bundled or downloaded before), downloads Lithium's build. Never fails the start: without
/// FFmpeg the server still runs, and says why media can't be read.
pub async fn ensure(ffmpeg: PathBuf, ffprobe: PathBuf, data_dir: &Path) -> (PathBuf, PathBuf) {
    let system = |path: &Path| path.parent().is_none_or(|p| p.as_os_str().is_empty());
    if works(&ffmpeg).await && works(&ffprobe).await {
        return (ffmpeg, ffprobe);
    }
    // Only the system's (PATH) are replaced: a path someone set is theirs to fix.
    if !(system(&ffmpeg) && system(&ffprobe)) {
        tracing::warn!(ffmpeg = %ffmpeg.display(), ffprobe = %ffprobe.display(), "FFmpeg doesn't run: check the configured paths");
        return (ffmpeg, ffprobe);
    }
    let base = std::env::var("LITHIUM_FFMPEG_DOWNLOADS").unwrap_or_else(|_| DOWNLOADS.into());
    tracing::info!("FFmpeg isn't installed: getting Lithium's FFmpeg {VERSION}");
    match download(&base, TARGET, PINNED, &downloaded_dir(data_dir)).await {
        Ok(dir) => {
            tracing::info!(dir = %dir.display(), "FFmpeg {VERSION} ready");
            (
                dir.join(file_name("ffmpeg")),
                dir.join(file_name("ffprobe")),
            )
        }
        Err(e) => {
            tracing::warn!("FFmpeg couldn't be downloaded, media can't be read until it is: {e:#}");
            (ffmpeg, ffprobe)
        }
    }
}

/// Downloads `ffmpeg` and `ffprobe` for `target` from `base` into `dir`: each `.gz` checked
/// against its pinned SHA-256 before it's unpacked, and only renamed into place once whole.
async fn download(base: &str, target: &str, sums: &str, dir: &Path) -> Result<PathBuf> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()?;
    tokio::fs::create_dir_all(dir).await?;
    for program in ["ffmpeg", "ffprobe"] {
        let file = format!(
            "{program}-{target}{}.gz",
            if cfg!(windows) { ".exe" } else { "" }
        );
        let Some(pinned) = pinned(sums, &file) else {
            bail!(
                "Lithium has no FFmpeg build for {target} yet: install FFmpeg, or set --ffmpeg and --ffprobe"
            );
        };
        let name = file_name(program);
        let url = format!("{}/{file}", base.trim_end_matches('/'));
        let response = client
            .get(&url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .with_context(|| format!("downloading {url}"))?;
        if response.content_length().is_some_and(|n| n > MOST) {
            bail!("{url} is too big");
        }
        let gz = response.bytes().await?;
        let got = hex(&Sha256::digest(&gz));
        if got != pinned {
            bail!("{url} isn't Lithium's build (SHA-256 {got}, expected {pinned})");
        }
        let part = dir.join(format!("{name}.part"));
        let unpacked = tokio::task::spawn_blocking(move || {
            let mut out = Vec::new();
            flate2::read::GzDecoder::new(&gz[..])
                .take(MOST)
                .read_to_end(&mut out)
                .map(|_| out)
        })
        .await??;
        tokio::fs::write(&part, unpacked).await?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            tokio::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).await?;
        }
        tokio::fs::rename(&part, dir.join(&name)).await?;
    }
    Ok(dir.to_path_buf())
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn configured_wins_then_downloaded_then_system() {
        let data = tempfile::tempdir().unwrap();
        assert_eq!(
            locate("ffmpeg", Some("/opt/ff/ffmpeg".into()), data.path()),
            PathBuf::from("/opt/ff/ffmpeg")
        );
        // Nothing beside the test binary, nothing downloaded: the system's.
        assert_eq!(locate("ffmpeg", None, data.path()), PathBuf::from("ffmpeg"));
        let dir = downloaded_dir(data.path());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(file_name("ffmpeg")), b"").unwrap();
        assert_eq!(
            locate("ffmpeg", None, data.path()),
            dir.join(file_name("ffmpeg"))
        );
    }

    /// A stub release: `ffmpeg-t.gz` and `ffprobe-t.gz` holding `body`.
    async fn release(body: &'static [u8]) -> (String, String) {
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all(body).unwrap();
        let gz = gz.finish().unwrap();
        let sum = hex(&Sha256::digest(&gz));
        let app = axum::Router::new().route(
            "/{file}",
            axum::routing::get(move || {
                let gz = gz.clone();
                async move { gz }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (base, sum)
    }

    #[tokio::test]
    async fn a_pinned_build_is_unpacked_a_tampered_one_refused() {
        let (base, sum) = release(b"#!/bin/sh\necho ffmpeg\n").await;
        let dir = tempfile::tempdir().unwrap();
        let ext = if cfg!(windows) { ".exe" } else { "" };
        let builds = format!("# pins\n{sum}  ffmpeg-t{ext}.gz\n{sum}  ffprobe-t{ext}.gz\n");
        let got = download(&base, "t", &builds, dir.path()).await.unwrap();
        assert_eq!(
            std::fs::read(got.join(file_name("ffmpeg"))).unwrap(),
            b"#!/bin/sh\necho ffmpeg\n"
        );

        let other = tempfile::tempdir().unwrap();
        let wrong = "0".repeat(64);
        let tampered = format!("{wrong}  ffmpeg-t{ext}.gz\n{wrong}  ffprobe-t{ext}.gz\n");
        let error = download(&base, "t", &tampered, other.path())
            .await
            .unwrap_err();
        assert!(
            error.to_string().contains("isn't Lithium's build"),
            "{error}"
        );
        assert!(!other.path().join(file_name("ffmpeg")).exists());
        assert!(
            !other
                .path()
                .join(format!("{}.part", file_name("ffmpeg")))
                .exists()
        );

        // A platform with no build: said plainly.
        let none = download(&base, "riscv", &builds, other.path())
            .await
            .unwrap_err();
        assert!(
            none.to_string().contains("no FFmpeg build for riscv"),
            "{none}"
        );
    }

    #[test]
    fn this_platform_build_is_pinned_when_lithium_has_one() {
        // The committed pins parse: every line is a 64-hex SHA-256 and a release file name.
        for line in PINNED.lines().filter(|l| !l.starts_with('#')) {
            let (sum, file) = line.split_once("  ").expect("<sha256>  <file>");
            assert!(
                sum.len() == 64 && sum.bytes().all(|b| b.is_ascii_hexdigit()),
                "{line}"
            );
            assert!(file.ends_with(".gz"), "{line}");
        }
        assert!(pinned(PINNED, "ffmpeg-riscv.gz").is_none());
    }

    #[test]
    fn downloads_come_from_this_version_release() {
        assert!(
            DOWNLOADS.ends_with(&format!("/ffmpeg-{VERSION}")),
            "{DOWNLOADS}"
        );
    }
}
