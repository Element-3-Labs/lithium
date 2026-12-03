//! The first megabyte of share files about to be played (the songs coming next), kept in memory:
//! they start without a round trip to the NAS, which is slow from outside its network.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Bytes kept of each file.
pub const HEAD: u64 = 1 << 20;
/// Files kept at most (about 48 MB).
const MOST: usize = 48;
/// A head this old is read again: the file may have changed on the share.
// shortcut: freshness by age, not by the file's change time; checking it means a NAS round trip.
const FRESH: Duration = Duration::from_secs(10 * 60);

/// A file's size and first bytes.
pub struct Head {
    pub size: u64,
    pub bytes: Vec<u8>,
    at: Instant,
}

#[derive(Default)]
pub struct Heads {
    kept: Mutex<VecDeque<(String, Arc<Head>)>>,
}

impl Heads {
    /// The head of `path`, if kept and fresh.
    pub fn get(&self, path: &str) -> Option<Arc<Head>> {
        let kept = self.kept.lock().expect("heads lock");
        kept.iter()
            .find(|(p, h)| p == path && h.at.elapsed() < FRESH)
            .map(|(_, h)| Arc::clone(h))
    }

    /// Keeps `bytes` (the start of `path`, `size` bytes long), dropping the oldest beyond the limit.
    pub fn put(&self, path: &str, size: u64, bytes: Vec<u8>) {
        let mut kept = self.kept.lock().expect("heads lock");
        kept.retain(|(p, _)| p != path);
        kept.push_back((
            path.to_owned(),
            Arc::new(Head {
                size,
                bytes,
                at: Instant::now(),
            }),
        ));
        while kept.len() > MOST {
            kept.pop_front();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_latest_heads_up_to_the_limit() {
        let heads = Heads::default();
        for n in 0..MOST + 2 {
            heads.put(&format!("smb://nas/s/{n}.flac"), 10, vec![n as u8]);
        }
        assert!(heads.get("smb://nas/s/0.flac").is_none(), "the oldest went");
        assert_eq!(
            heads
                .get(&format!("smb://nas/s/{}.flac", MOST + 1))
                .unwrap()
                .bytes,
            vec![(MOST + 1) as u8]
        );
        heads.put("smb://nas/s/5.flac", 20, vec![9]);
        assert_eq!(
            heads.get("smb://nas/s/5.flac").unwrap().size,
            20,
            "replaced, not doubled"
        );
    }
}
