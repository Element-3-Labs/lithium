//! The server's Ed25519 keypair: its identity towards other servers and apps.
//!
//! The 32 secret bytes are the same ones iroh uses for a node key, so the M5 p2p endpoint
//! loads this file as is and its node id is [`ServerKey::public_key`].

use std::io::Write;
use std::path::Path;

use anyhow::{Context, Result, bail};
use ed25519_dalek::SigningKey;

pub const KEY_FILE: &str = "identity.key";

pub struct ServerKey(SigningKey);

impl ServerKey {
    /// Reads `identity.key` from `data_dir`, creating it (mode 0600) on first start.
    /// A file of the wrong size is an error: replacing it would change who this server is.
    pub fn load_or_create(data_dir: &Path) -> Result<Self> {
        let path = data_dir.join(KEY_FILE);
        match std::fs::read(&path) {
            Ok(bytes) => {
                let Ok(secret) = <[u8; 32]>::try_from(bytes.as_slice()) else {
                    bail!(
                        "{} is not a valid server key ({} bytes, expected 32); restore it from a backup",
                        path.display(),
                        bytes.len()
                    );
                };
                Ok(Self(SigningKey::from_bytes(&secret)))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let secret: [u8; 32] = rand::random();
                let mut options = std::fs::OpenOptions::new();
                options.write(true).create_new(true);
                #[cfg(unix)]
                std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
                let mut file = options
                    .open(&path)
                    .with_context(|| format!("cannot create {}", path.display()))?;
                file.write_all(&secret)
                    .and_then(|()| file.sync_all())
                    .with_context(|| format!("cannot write {}", path.display()))?;
                Ok(Self(SigningKey::from_bytes(&secret)))
            }
            Err(e) => Err(e).with_context(|| format!("cannot read {}", path.display())),
        }
    }

    /// The secret key bytes, for the iroh endpoint (same key, same identity).
    pub fn secret_bytes(&self) -> [u8; 32] {
        self.0.to_bytes()
    }

    /// The public key in z-base-32 (52 characters), as iroh shows node ids in DNS.
    pub fn public_key(&self) -> String {
        zbase32(self.0.verifying_key().as_bytes())
    }
}

const ZBASE32: &[u8; 32] = b"ybndrfg8ejkmcpqxot1uwisza345h769";

/// z-base-32: 5 bits per character, most significant first, no padding.
fn zbase32(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 8 / 5 + 1);
    let (mut buffer, mut bits) = (0u16, 0u8);
    for &byte in bytes {
        buffer = (buffer << 8) | u16::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(ZBASE32[usize::from((buffer >> bits) & 31)] as char);
        }
    }
    if bits > 0 {
        out.push(ZBASE32[usize::from((buffer << (5 - bits)) & 31)] as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zbase32_matches_reference() {
        // Bytes 0..32, encoded with base32 and mapped to the z-base-32 alphabet.
        let bytes: Vec<u8> = (0..32).collect();
        assert_eq!(
            zbase32(&bytes),
            "yyyoryarywdyqnyjbefoadeqbhebnrounoktcfaadrpbs8y7daxo"
        );
        assert_eq!(zbase32(&[]), "");
    }

    #[test]
    fn key_persists_and_differs_per_data_dir() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let first = ServerKey::load_or_create(a.path()).unwrap().public_key();
        assert_eq!(first.len(), 52);
        assert_eq!(
            ServerKey::load_or_create(a.path()).unwrap().public_key(),
            first
        );
        assert_ne!(
            ServerKey::load_or_create(b.path()).unwrap().public_key(),
            first
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(a.path().join(KEY_FILE))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn corrupt_key_file_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(KEY_FILE), b"short").unwrap();
        let error = ServerKey::load_or_create(dir.path())
            .err()
            .expect("must fail");
        assert!(format!("{error:#}").contains(KEY_FILE), "{error:#}");
        assert_eq!(std::fs::read(dir.path().join(KEY_FILE)).unwrap(), b"short");
    }
}
