//! Stored passwords (ChaCha20-Poly1305) and loopback tokens (HMAC-SHA256), both keyed by
//! `<data dir>/secrets.key`: 32 random bytes, readable by the server's user only.
//!
//! This protects a copy of the database on its own (a backup, a database shared in a bug report),
//! not a copy of the whole data folder, which holds the key too.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use sha2::{Digest, Sha256};

/// The key file, created on first use.
pub struct Secrets {
    path: PathBuf,
    key: Mutex<Option<[u8; 32]>>,
}

/// A stored value that can't be opened: the key file is gone or was replaced.
#[derive(Debug, thiserror::Error)]
#[error("the stored password can't be read anymore; enter it again")]
pub struct Unreadable;

impl Secrets {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            path: data_dir.join("secrets.key"),
            key: Mutex::new(None),
        }
    }

    /// The key, read from its file, or created there (0600) when `create`.
    fn key(&self, create: bool) -> std::io::Result<Option<[u8; 32]>> {
        let mut cached = self.key.lock().expect("secrets lock");
        if cached.is_some() {
            return Ok(*cached);
        }
        let key = match std::fs::read(&self.path) {
            Ok(bytes) => Some(bytes.try_into().map_err(|_| {
                std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "secrets.key isn't 32 bytes",
                )
            })?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && create => {
                let key: [u8; 32] = rand::random();
                let mut options = std::fs::OpenOptions::new();
                options.write(true).create_new(true);
                #[cfg(unix)]
                std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
                options.open(&self.path)?.write_all(&key)?;
                Some(key)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        *cached = key;
        Ok(key)
    }

    /// `value` encrypted with a random nonce: `base64(nonce || ciphertext)`.
    pub fn seal(&self, value: &str) -> std::io::Result<String> {
        let key = self.key(true)?.expect("created");
        let cipher = ChaCha20Poly1305::new(&Key::from(key));
        let nonce: [u8; 12] = rand::random();
        let sealed = cipher
            .encrypt(&Nonce::from(nonce), value.as_bytes())
            .map_err(|_| std::io::Error::other("encryption failed"))?;
        Ok(STANDARD.encode([nonce.as_slice(), &sealed].concat()))
    }

    /// A value [`Secrets::seal`] made, when the key still opens it.
    pub fn open(&self, sealed: &str) -> Result<String, Unreadable> {
        let key = self.key(false).ok().flatten().ok_or(Unreadable)?;
        let bytes = STANDARD.decode(sealed).map_err(|_| Unreadable)?;
        if bytes.len() < 12 {
            return Err(Unreadable);
        }
        let (nonce, data) = bytes.split_at(12);
        let nonce: [u8; 12] = nonce.try_into().map_err(|_| Unreadable)?;
        let plain = ChaCha20Poly1305::new(&Key::from(key))
            .decrypt(&Nonce::from(nonce), data)
            .map_err(|_| Unreadable)?;
        String::from_utf8(plain).map_err(|_| Unreadable)
    }

    /// HMAC-SHA256 of `message` under a key derived from the secrets key, hex encoded.
    pub fn sign(&self, message: &str) -> std::io::Result<String> {
        let key = self.key(true)?.expect("created");
        let derived = Sha256::digest([b"lithium loopback token\0".as_slice(), &key].concat());
        Ok(hmac(&derived, message.as_bytes())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect())
    }
}

/// HMAC-SHA256 (RFC 2104) for a 32-byte key.
fn hmac(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut block = [0u8; 64];
    block[..key.len()].copy_from_slice(key);
    let pad = |byte: u8| block.map(|b| b ^ byte);
    let inner = Sha256::digest([pad(0x36).as_slice(), message].concat());
    Sha256::digest([pad(0x5c).as_slice(), &inner].concat()).into()
}

/// Compares two strings in time independent of where they differ.
pub fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |acc, (x, y)| acc | (x ^ y))
            == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_matches_rfc_4231() {
        // Test case 2: key "Jefe", data "what do ya want for nothing?".
        let mut key = [0u8; 32];
        key[..4].copy_from_slice(b"Jefe");
        let mac: String = hmac(&key[..4], b"what do ya want for nothing?")
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert_eq!(
            mac,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn sealed_values_round_trip_and_refuse_tampering() {
        let dir = tempfile_dir();
        let secrets = Secrets::new(&dir);
        let sealed = secrets.seal("hunter2").unwrap();
        assert_ne!(sealed, "hunter2");
        assert_eq!(secrets.open(&sealed).unwrap(), "hunter2");
        // A fresh nonce each time.
        assert_ne!(secrets.seal("hunter2").unwrap(), sealed);
        let mut bytes = STANDARD.decode(&sealed).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        assert!(secrets.open(&STANDARD.encode(bytes)).is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join("secrets.key"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        // The key file gone: the value needs entering again.
        std::fs::remove_file(dir.join("secrets.key")).unwrap();
        assert!(Secrets::new(&dir).open(&sealed).is_err());
        std::fs::remove_dir_all(dir).ok();
    }

    fn tempfile_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lithium-secrets-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }
}
