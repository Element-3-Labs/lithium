//! The backup file: a zip holding `manifest.json`, the database snapshot, the keys, the config file
//! and the chosen folders of the data folder. Entries are AES-256 encrypted when a password is
//! given; the manifest stays readable, so a backup can be listed and inspected before its password
//! is asked for.

use std::fs::File;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use ::zip::result::ZipError;
use ::zip::write::SimpleFileOptions;
use ::zip::{AesMode, CompressionMethod, ZipArchive, ZipWriter};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use utoipa::ToSchema;

use super::Parts;

pub const MANIFEST: &str = "manifest.json";
/// Bumped when the archive's layout changes in a way an older server can't read.
pub const FORMAT: u32 = 1;
/// The single files always saved, besides the database.
pub const KEY_FILES: [&str; 3] = ["identity.key", "secrets.key", "lithium.toml"];

/// What a backup says about itself.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq)]
#[schema(as = BackupManifest)]
pub struct Manifest {
    pub format: u32,
    pub server_version: String,
    /// The last database migration applied.
    pub schema: i64,
    pub server_id: String,
    pub server_name: String,
    /// When it was made (RFC 3339, UTC).
    pub created: String,
    pub encrypted: bool,
    pub parts: Parts,
    /// The data folder it came from; restoring elsewhere rewrites paths under it.
    pub data_dir: String,
    /// The libraries' folders, for remapping on another machine.
    pub library_folders: Vec<String>,
    pub files: Vec<Entry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, PartialEq)]
#[schema(as = BackupEntry)]
pub struct Entry {
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

/// Why a backup can't be opened.
#[derive(Debug, thiserror::Error)]
pub enum OpenError {
    #[error("This backup is protected by a password.")]
    PasswordNeeded,
    #[error("Wrong password.")]
    WrongPassword,
    #[error("This file isn't a Lithium backup.")]
    NotABackup,
    #[error("This backup is damaged: {0}")]
    Damaged(String),
    #[error("This backup was made by a newer Lithium ({0}). Update this server first.")]
    Newer(String),
    #[error(transparent)]
    Io(#[from] io::Error),
}

/// The files to put in a backup: their names in the archive and where they are now.
pub fn files(
    data_dir: &Path,
    snapshot: &Path,
    parts: &Parts,
) -> io::Result<Vec<(String, PathBuf)>> {
    let mut files = vec![(
        crate::db::DATABASE_FILE_NAME.to_owned(),
        snapshot.to_path_buf(),
    )];
    for name in KEY_FILES {
        let path = data_dir.join(name);
        if path.is_file() {
            files.push((name.to_owned(), path));
        }
    }
    for folder in parts.folders() {
        let root = data_dir.join(folder);
        if !root.is_dir() {
            continue;
        }
        for entry in walkdir::WalkDir::new(&root).sort_by_file_name() {
            let entry = entry.map_err(io::Error::other)?;
            if !entry.file_type().is_file() {
                continue;
            }
            let relative = entry
                .path()
                .strip_prefix(data_dir)
                .expect("under the data folder");
            let name = relative
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            files.push((name, entry.path().to_path_buf()));
        }
    }
    Ok(files)
}

/// Writes the archive to `out`. `manifest.files` is filled in here. `cancelled` is checked between
/// files.
pub fn write(
    out: &Path,
    mut manifest: Manifest,
    files: &[(String, PathBuf)],
    password: Option<&str>,
    mut progress: impl FnMut(&str) -> bool,
) -> io::Result<Manifest> {
    let mut zip = ZipWriter::new(File::create(out)?);
    let base = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    manifest.encrypted = password.is_some();
    manifest.files.clear();
    for (name, path) in files {
        if !progress(name) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
        }
        let mut source = File::open(path)?;
        let size = source.metadata()?.len();
        let mut options = base.large_file(size >= u32::MAX as u64);
        if let Some(password) = password {
            options = options.with_aes_encryption(AesMode::Aes256, password);
        }
        zip.start_file(name.as_str(), options)
            .map_err(io::Error::other)?;
        let (copied, sha256) = copy_hashed(&mut source, &mut zip)?;
        manifest.files.push(Entry {
            name: name.clone(),
            size: copied,
            sha256,
        });
    }
    zip.start_file(MANIFEST, base).map_err(io::Error::other)?;
    zip.write_all(&serde_json::to_vec_pretty(&manifest)?)?;
    zip.finish().map_err(io::Error::other)?.sync_all()?;
    Ok(manifest)
}

fn copy_hashed(from: &mut impl Read, to: &mut impl Write) -> io::Result<(u64, String)> {
    let mut hash = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    let mut total = 0;
    loop {
        let n = from.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        to.write_all(&buf[..n])?;
        total += n as u64;
    }
    Ok((total, hex(&hash.finalize())))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The manifest alone, readable without the password.
pub fn manifest(path: &Path) -> Result<Manifest, OpenError> {
    let mut zip = ZipArchive::new(File::open(path)?).map_err(|_| OpenError::NotABackup)?;
    read_manifest(&mut zip)
}

fn read_manifest(zip: &mut ZipArchive<File>) -> Result<Manifest, OpenError> {
    let mut text = String::new();
    zip.by_name(MANIFEST)
        .map_err(|_| OpenError::NotABackup)?
        .read_to_string(&mut text)
        .map_err(|_| OpenError::NotABackup)?;
    let manifest: Manifest = serde_json::from_str(&text).map_err(|_| OpenError::NotABackup)?;
    if manifest.format > FORMAT {
        return Err(OpenError::Newer(manifest.server_version));
    }
    Ok(manifest)
}

/// Unpacks every file of the backup into `dest`, checking each against the manifest: nothing
/// missing, nothing extra, sizes and hashes equal.
pub fn unpack(path: &Path, dest: &Path, password: Option<&str>) -> Result<Manifest, OpenError> {
    let mut zip = ZipArchive::new(File::open(path)?).map_err(|_| OpenError::NotABackup)?;
    let manifest = read_manifest(&mut zip)?;
    if manifest.encrypted && password.is_none_or(str::is_empty) {
        return Err(OpenError::PasswordNeeded);
    }
    let names: Vec<String> = zip
        .file_names()
        .map(|n| n.map(|n| n.into_owned()))
        .collect::<Result<_, _>>()
        .map_err(|e| OpenError::Damaged(e.to_string()))?;
    for expected in &manifest.files {
        if !names.contains(&expected.name) {
            return Err(OpenError::Damaged(format!("{} is missing", expected.name)));
        }
    }
    for i in 0..zip.len() {
        let mut file = match (manifest.encrypted, password) {
            (true, Some(password)) => zip.by_index_decrypt(i, password.as_bytes()),
            _ => zip.by_index(i),
        }
        .map_err(|e| match e {
            ZipError::InvalidPassword => OpenError::WrongPassword,
            ZipError::UnsupportedArchive(m) if m.contains("assword") => OpenError::PasswordNeeded,
            e => OpenError::Damaged(e.to_string()),
        })?;
        let name = file
            .name()
            .map_err(|e| OpenError::Damaged(e.to_string()))?
            .into_owned();
        if name == MANIFEST {
            continue;
        }
        let Some(expected) = manifest.files.iter().find(|f| f.name == name) else {
            return Err(OpenError::Damaged(format!("{name} isn't listed")));
        };
        // Refuses absolute paths and `..`, so nothing lands outside `dest`.
        let Some(relative) = file.enclosed_name() else {
            return Err(OpenError::Damaged(format!("{name} has an unsafe name")));
        };
        let target = dest.join(relative);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut out = File::create(&target)?;
        let copied = copy_hashed(&mut file, &mut out);
        let (size, sha256) = copied.map_err(|e| {
            // AES entries check their MAC at the end of the data.
            if e.to_string().contains("assword") || e.to_string().contains("MAC") {
                OpenError::WrongPassword
            } else {
                OpenError::Damaged(format!("{name}: {e}"))
            }
        })?;
        if size != expected.size || sha256 != expected.sha256 {
            return Err(OpenError::Damaged(format!(
                "{name} doesn't match its checksum"
            )));
        }
    }
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest() -> Manifest {
        Manifest {
            format: FORMAT,
            server_version: "1.0.0".into(),
            schema: 1,
            server_id: "id".into(),
            server_name: "Den".into(),
            created: "2026-12-07T03:00:00Z".into(),
            encrypted: false,
            parts: Parts::default(),
            data_dir: "/data".into(),
            library_folders: vec![],
            files: vec![],
        }
    }

    fn sample(dir: &Path) -> Vec<(String, PathBuf)> {
        std::fs::write(dir.join("a.db"), b"database").unwrap();
        std::fs::create_dir_all(dir.join("subtitles/7")).unwrap();
        std::fs::write(dir.join("subtitles/7/en.srt"), b"1\n00:00 --> 00:01\nHi").unwrap();
        vec![
            ("lithium.db".into(), dir.join("a.db")),
            ("subtitles/7/en.srt".into(), dir.join("subtitles/7/en.srt")),
        ]
    }

    #[test]
    fn round_trip_checks_every_file() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("b.zip");
        let written = write(&out, manifest(), &sample(dir.path()), None, |_| true).unwrap();
        assert_eq!(written.files.len(), 2);
        assert_eq!(super::manifest(&out).unwrap(), written);
        let dest = dir.path().join("out");
        unpack(&out, &dest, None).unwrap();
        assert_eq!(std::fs::read(dest.join("lithium.db")).unwrap(), b"database");
        assert!(dest.join("subtitles/7/en.srt").is_file());
    }

    #[test]
    fn password_is_needed_and_checked() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("b.zip");
        write(
            &out,
            manifest(),
            &sample(dir.path()),
            Some("correct horse"),
            |_| true,
        )
        .unwrap();
        assert!(super::manifest(&out).unwrap().encrypted);
        let dest = dir.path().join("out");
        assert!(matches!(
            unpack(&out, &dest, None),
            Err(OpenError::PasswordNeeded)
        ));
        assert!(matches!(
            unpack(&out, &dest, Some("wrong")),
            Err(OpenError::WrongPassword)
        ));
        unpack(&out, &dest, Some("correct horse")).unwrap();
        assert_eq!(std::fs::read(dest.join("lithium.db")).unwrap(), b"database");
    }

    #[test]
    fn a_changed_file_is_damage() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("b.zip");
        let mut m = manifest();
        m.files.clear();
        let written = write(&out, m, &sample(dir.path()), None, |_| true).unwrap();
        // Same archive, a manifest that disagrees with the database's hash.
        let mut wrong = written.clone();
        wrong.files[0].sha256 = "0".repeat(64);
        let tampered = dir.path().join("t.zip");
        let mut zip = ZipWriter::new(File::create(&tampered).unwrap());
        let mut source = ZipArchive::new(File::open(&out).unwrap()).unwrap();
        for i in 0..source.len() {
            let file = source.by_index_raw(i).unwrap();
            if file.name().unwrap() != MANIFEST {
                zip.raw_copy_file(file).unwrap();
            }
        }
        zip.start_file(MANIFEST, SimpleFileOptions::default())
            .unwrap();
        zip.write_all(&serde_json::to_vec(&wrong).unwrap()).unwrap();
        zip.finish().unwrap();
        let err = unpack(&tampered, &dir.path().join("out"), None).unwrap_err();
        assert!(
            matches!(err, OpenError::Damaged(ref m) if m.contains("lithium.db")),
            "{err}"
        );
    }

    #[test]
    fn newer_format_and_foreign_files_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("b.zip");
        let mut m = manifest();
        m.format = FORMAT + 1;
        write(&out, m, &[], None, |_| true).unwrap();
        assert!(matches!(super::manifest(&out), Err(OpenError::Newer(_))));
        std::fs::write(dir.path().join("x.zip"), b"not a zip").unwrap();
        assert!(matches!(
            super::manifest(&dir.path().join("x.zip")),
            Err(OpenError::NotABackup)
        ));
    }

    #[test]
    fn files_lists_the_chosen_folders_only() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        std::fs::write(d.join("identity.key"), [1; 32]).unwrap();
        std::fs::write(d.join("secrets.key"), [2; 32]).unwrap();
        for f in [
            "subtitles/1/a.srt",
            "images/2/poster.jpg",
            "downloads/movie.mkv",
            "transcode/x.ts",
        ] {
            std::fs::create_dir_all(d.join(f).parent().unwrap()).unwrap();
            std::fs::write(d.join(f), b"x").unwrap();
        }
        let parts = Parts {
            artwork: false,
            ..Parts::default()
        };
        let names: Vec<String> = files(d, &d.join("snap.db"), &parts)
            .unwrap()
            .into_iter()
            .map(|(n, _)| n)
            .collect();
        assert_eq!(
            names,
            [
                "lithium.db",
                "identity.key",
                "secrets.key",
                "subtitles/1/a.srt"
            ]
        );
    }
}
