//! A streamed ZIP archive of files stored as they are (no compression: video and audio don't
//! shrink). ZIP64 throughout, so files and archives over 4 GB work; each file's size and CRC
//! follow its data (a data descriptor), so nothing is read twice.

use std::collections::HashSet;
use std::future::Future;
use std::io;

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

/// General-purpose flags: sizes and CRC after the data (bit 3), UTF-8 names (bit 11).
const FLAGS: u16 = 0x0808;
/// ZIP64 needs version 4.5.
const VERSION: u16 = 45;
/// 1980-01-01 00:00 in MS-DOS format: the files' own times aren't kept.
const DOS_TIME: u16 = 0;
const DOS_DATE: u16 = (1 << 5) | 1;

struct Written {
    name: String,
    crc: u32,
    size: u64,
    offset: u64,
}

/// Writes the archive to `out`: entry `i` is named `names[i]` and read from `open(i)`.
pub async fn write<W, F, Fut, R>(out: &mut W, names: &[String], mut open: F) -> io::Result<()>
where
    W: AsyncWrite + Unpin,
    F: FnMut(usize) -> Fut,
    Fut: Future<Output = io::Result<R>>,
    R: AsyncRead + Unpin,
{
    let mut offset = 0u64;
    let mut written = Vec::with_capacity(names.len());
    let mut buffer = vec![0u8; 256 * 1024];
    for (i, name) in names.iter().enumerate() {
        let header = local_header(name);
        out.write_all(&header).await?;
        let start = offset;
        offset += header.len() as u64;

        let mut file = open(i).await?;
        let mut crc = crc32fast::Hasher::new();
        let mut size = 0u64;
        loop {
            let n = file.read(&mut buffer).await?;
            if n == 0 {
                break;
            }
            crc.update(&buffer[..n]);
            out.write_all(&buffer[..n]).await?;
            size += n as u64;
        }
        let crc = crc.finalize();
        let descriptor = data_descriptor(crc, size);
        out.write_all(&descriptor).await?;
        offset += size + descriptor.len() as u64;
        written.push(Written {
            name: name.clone(),
            crc,
            size,
            offset: start,
        });
    }

    let directory_start = offset;
    let mut directory = Vec::new();
    for entry in &written {
        directory.extend(central_header(entry));
    }
    let directory_size = directory.len() as u64;
    out.write_all(&directory).await?;
    let zip64_end = directory_start + directory_size;
    out.write_all(&end_records(
        written.len() as u64,
        directory_size,
        directory_start,
        zip64_end,
    ))
    .await?;
    out.flush().await
}

fn local_header(name: &str) -> Vec<u8> {
    let mut h = Vec::with_capacity(30 + name.len() + 20);
    h.extend(0x0403_4b50u32.to_le_bytes());
    h.extend(VERSION.to_le_bytes());
    h.extend(FLAGS.to_le_bytes());
    h.extend(0u16.to_le_bytes()); // stored
    h.extend(DOS_TIME.to_le_bytes());
    h.extend(DOS_DATE.to_le_bytes());
    h.extend(0u32.to_le_bytes()); // CRC: in the data descriptor
    h.extend(u32::MAX.to_le_bytes()); // sizes: in ZIP64 fields
    h.extend(u32::MAX.to_le_bytes());
    h.extend((name.len() as u16).to_le_bytes());
    h.extend(20u16.to_le_bytes());
    h.extend(name.as_bytes());
    // ZIP64 extra field: both sizes, known after the data.
    h.extend(0x0001u16.to_le_bytes());
    h.extend(16u16.to_le_bytes());
    h.extend(0u64.to_le_bytes());
    h.extend(0u64.to_le_bytes());
    h
}

fn data_descriptor(crc: u32, size: u64) -> Vec<u8> {
    let mut d = Vec::with_capacity(24);
    d.extend(0x0807_4b50u32.to_le_bytes());
    d.extend(crc.to_le_bytes());
    d.extend(size.to_le_bytes()); // compressed (stored: the same)
    d.extend(size.to_le_bytes());
    d
}

fn central_header(entry: &Written) -> Vec<u8> {
    let mut h = Vec::with_capacity(46 + entry.name.len() + 28);
    h.extend(0x0201_4b50u32.to_le_bytes());
    h.extend(VERSION.to_le_bytes()); // made by
    h.extend(VERSION.to_le_bytes()); // needed
    h.extend(FLAGS.to_le_bytes());
    h.extend(0u16.to_le_bytes());
    h.extend(DOS_TIME.to_le_bytes());
    h.extend(DOS_DATE.to_le_bytes());
    h.extend(entry.crc.to_le_bytes());
    h.extend(u32::MAX.to_le_bytes());
    h.extend(u32::MAX.to_le_bytes());
    h.extend((entry.name.len() as u16).to_le_bytes());
    h.extend(28u16.to_le_bytes()); // extra
    h.extend(0u16.to_le_bytes()); // comment
    h.extend(0u16.to_le_bytes()); // disk
    h.extend(0u16.to_le_bytes()); // internal attributes
    h.extend(0u32.to_le_bytes()); // external attributes
    h.extend(u32::MAX.to_le_bytes()); // offset: in the ZIP64 field
    h.extend(entry.name.as_bytes());
    h.extend(0x0001u16.to_le_bytes());
    h.extend(24u16.to_le_bytes());
    h.extend(entry.size.to_le_bytes());
    h.extend(entry.size.to_le_bytes());
    h.extend(entry.offset.to_le_bytes());
    h
}

/// The ZIP64 end record and locator, then the classic end record (with the real values when
/// they fit, which older tools prefer).
fn end_records(entries: u64, directory_size: u64, directory_start: u64, zip64_end: u64) -> Vec<u8> {
    let mut e = Vec::with_capacity(56 + 20 + 22);
    e.extend(0x0606_4b50u32.to_le_bytes());
    e.extend(44u64.to_le_bytes());
    e.extend(VERSION.to_le_bytes());
    e.extend(VERSION.to_le_bytes());
    e.extend(0u32.to_le_bytes());
    e.extend(0u32.to_le_bytes());
    e.extend(entries.to_le_bytes());
    e.extend(entries.to_le_bytes());
    e.extend(directory_size.to_le_bytes());
    e.extend(directory_start.to_le_bytes());

    e.extend(0x0706_4b50u32.to_le_bytes());
    e.extend(0u32.to_le_bytes());
    e.extend(zip64_end.to_le_bytes());
    e.extend(1u32.to_le_bytes());

    let count = u16::try_from(entries).unwrap_or(u16::MAX);
    e.extend(0x0605_4b50u32.to_le_bytes());
    e.extend(0u16.to_le_bytes());
    e.extend(0u16.to_le_bytes());
    e.extend(count.to_le_bytes());
    e.extend(count.to_le_bytes());
    e.extend(
        u32::try_from(directory_size)
            .unwrap_or(u32::MAX)
            .to_le_bytes(),
    );
    e.extend(
        u32::try_from(directory_start)
            .unwrap_or(u32::MAX)
            .to_le_bytes(),
    );
    e.extend(0u16.to_le_bytes());
    e
}

/// Entry names every file system accepts, from `/`-separated paths of titles and file names:
/// no `..`, no separators or reserved characters inside a part, parts kept short, and the same
/// name twice numbered (`name (2).ext`).
pub fn safe_names(paths: &[Vec<String>]) -> Vec<String> {
    let mut seen = HashSet::new();
    paths
        .iter()
        .map(|parts| {
            let parts: Vec<String> = parts.iter().map(|p| safe_part(p)).collect();
            let name = parts.join("/");
            let mut candidate = name.clone();
            let mut n = 2;
            while !seen.insert(candidate.to_lowercase()) {
                candidate = numbered(&name, n);
                n += 1;
            }
            candidate
        })
        .collect()
}

fn safe_part(part: &str) -> String {
    let cleaned: String = part
        .chars()
        .map(|c| match c {
            '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').trim();
    let mut out = String::new();
    for c in trimmed.chars() {
        if out.len() + c.len_utf8() > 200 {
            break;
        }
        out.push(c);
    }
    if out.is_empty() || out == "." || out == ".." {
        "_".into()
    } else {
        out
    }
}

fn numbered(name: &str, n: u32) -> String {
    let (dir, file) = name.rsplit_once('/').map_or(("", name), |(d, f)| (d, f));
    let (stem, ext) = match file.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
        _ => (file, String::new()),
    };
    let file = format!("{stem} ({n}){ext}");
    if dir.is_empty() {
        file
    } else {
        format!("{dir}/{file}")
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::pin::Pin;
    use std::task::{Context, Poll};

    /// One entry of an archive's central directory: name, CRC, size, local header offset.
    pub(crate) type Listed = (String, u32, u64, u64);

    /// Reads an archive's central directory through the ZIP64 records, as unzip does.
    pub(crate) fn list(tail: &[u8], total: u64) -> Vec<Listed> {
        let at = |abs: u64| (abs - (total - tail.len() as u64)) as usize;
        let u16_at = |i: usize| u16::from_le_bytes(tail[i..i + 2].try_into().unwrap());
        let u32_at = |i: usize| u32::from_le_bytes(tail[i..i + 4].try_into().unwrap());
        let u64_at = |i: usize| u64::from_le_bytes(tail[i..i + 8].try_into().unwrap());
        let end = tail.len() - 22;
        assert_eq!(u32_at(end), 0x0605_4b50, "end record");
        let locator = end - 20;
        assert_eq!(u32_at(locator), 0x0706_4b50, "ZIP64 locator");
        let zip64 = at(u64_at(locator + 8));
        assert_eq!(u32_at(zip64), 0x0606_4b50, "ZIP64 end record");
        let entries = u64_at(zip64 + 32);
        let mut i = at(u64_at(zip64 + 48));
        let mut out = Vec::new();
        for _ in 0..entries {
            assert_eq!(u32_at(i), 0x0201_4b50, "central header");
            let crc = u32_at(i + 16);
            let name_len = u16_at(i + 28) as usize;
            let extra_len = u16_at(i + 30) as usize;
            let name = String::from_utf8(tail[i + 46..i + 46 + name_len].to_vec()).unwrap();
            let extra = i + 46 + name_len;
            assert_eq!(u16_at(extra), 0x0001, "ZIP64 extra");
            out.push((name, crc, u64_at(extra + 4), u64_at(extra + 20)));
            i = extra + extra_len;
        }
        out
    }

    #[tokio::test]
    async fn a_small_archive_lists_its_files_and_passes_unzip() {
        let files: Vec<Vec<u8>> = vec![b"hello lithium".to_vec(), vec![7u8; 300_000], Vec::new()];
        let names = safe_names(&[
            vec!["Album".into(), "01 - Intro.flac".into()],
            vec!["Album".into(), "02 - Long: song?.flac".into()],
            vec!["Album".into(), "01 - Intro.flac".into()],
        ]);
        assert_eq!(
            names,
            [
                "Album/01 - Intro.flac",
                "Album/02 - Long_ song_.flac",
                "Album/01 - Intro (2).flac"
            ]
        );
        let mut archive = Vec::new();
        let data = files.clone();
        write(&mut archive, &names, |i| {
            let bytes = data[i].clone();
            async move { Ok(std::io::Cursor::new(bytes)) }
        })
        .await
        .unwrap();

        let listed = list(&archive, archive.len() as u64);
        for ((name, crc, size, _), (expected, data)) in listed.iter().zip(names.iter().zip(&files))
        {
            assert_eq!(name, expected);
            assert_eq!(*size, data.len() as u64);
            assert_eq!(*crc, crc32fast::hash(data));
        }

        let path = std::env::temp_dir().join(format!("lithium-zip-{}.zip", std::process::id()));
        std::fs::write(&path, &archive).unwrap();
        if let Ok(out) = std::process::Command::new("unzip")
            .arg("-t")
            .arg(&path)
            .output()
        {
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stdout)
            );
        }
        std::fs::remove_file(path).ok();
    }

    /// Counts what's written, keeping only the last bytes (the central directory).
    struct Tail {
        total: u64,
        tail: Vec<u8>,
    }

    impl AsyncWrite for Tail {
        fn poll_write(
            mut self: Pin<&mut Self>,
            _: &mut Context<'_>,
            buf: &[u8],
        ) -> Poll<io::Result<usize>> {
            self.total += buf.len() as u64;
            self.tail.extend_from_slice(buf);
            let excess = self.tail.len().saturating_sub(4096);
            self.tail.drain(..excess);
            Poll::Ready(Ok(buf.len()))
        }
        fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
            Poll::Ready(Ok(()))
        }
        fn poll_shutdown(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
            Poll::Ready(Ok(()))
        }
    }

    #[tokio::test]
    async fn an_entry_over_4_gb_gets_zip64_sizes_and_offsets() {
        let big = 4_500_000_000u64;
        let mut out = Tail {
            total: 0,
            tail: Vec::new(),
        };
        let names = vec![
            "Show/Season 01/big.mkv".to_owned(),
            "Show/after.nfo".to_owned(),
        ];
        write(&mut out, &names, |i| async move {
            Ok(tokio::io::repeat(0).take(if i == 0 { big } else { 3 }))
        })
        .await
        .unwrap();
        let listed = list(&out.tail, out.total);
        assert_eq!(listed[0].2, big);
        assert_eq!(listed[1].2, 3);
        assert!(
            listed[1].3 > u64::from(u32::MAX),
            "the second file starts past 4 GB"
        );
    }

    #[test]
    fn names_are_safe_on_every_file_system() {
        let names = safe_names(&[
            vec!["..".into(), "a/b\\c".into()],
            vec!["  Movie.  ".into(), "x\u{0}y*.mkv".into()],
            vec!["É".repeat(150), "f.mkv".into()],
        ]);
        assert_eq!(names[0], "_/a_b_c");
        assert_eq!(names[1], "Movie/x_y_.mkv");
        assert!(names[2].split('/').next().unwrap().len() <= 200);
    }
}
