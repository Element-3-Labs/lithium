//! The server's log lines kept on disk: one JSON line per log line, one file per local day
//! (`<data_dir>/logs/lithium-YYYY-MM-DD.jsonl`), the files of more than `KEPT_DAYS` deleted. The
//! Logs page reads a past day from them (`GET /api/v1/server/logs?day=`).
//!
//! Lines are handed to one writer thread through a bounded channel: logging never waits on the disk,
//! and lines that can't be written in time are dropped.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write as _};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::time::Duration;

use chrono::{Local, NaiveDate};
use serde::Serialize;

use crate::logbuffer::LogLine;

/// Days of logs kept, today included.
pub const KEPT_DAYS: i64 = 14;
/// Lines waiting for the writer before new ones are dropped.
const QUEUE: usize = 10_000;
/// The most lines a day's read returns: its last ones.
pub const MAX_READ: usize = 100_000;

static SINK: OnceLock<SyncSender<LogLine>> = OnceLock::new();

/// Starts writing log lines in `dir` (created if missing). Once per process.
pub fn start(dir: PathBuf) -> io::Result<()> {
    fs::create_dir_all(&dir)?;
    let (tx, rx) = mpsc::sync_channel(QUEUE);
    if SINK.set(tx).is_err() {
        return Ok(());
    }
    std::thread::Builder::new()
        .name("log-files".into())
        .spawn(move || run(Writer::new(dir), rx))?;
    Ok(())
}

/// Queues a line for the files, if they're on; never waits.
pub fn send(line: &LogLine) {
    if let Some(tx) = SINK.get() {
        let _ = tx.try_send(line.clone());
    }
}

fn run(mut writer: Writer, rx: Receiver<LogLine>) {
    loop {
        match rx.recv_timeout(Duration::from_secs(1)) {
            Ok(line) => {
                // shortcut: a disk error drops the line; the stdout log still has it.
                let _ = writer.write(&line, Local::now().date_naive());
            }
            // Written out once the burst is over.
            Err(RecvTimeoutError::Timeout) => writer.flush(),
            Err(RecvTimeoutError::Disconnected) => return writer.flush(),
        }
    }
}

/// The line as stored: the Logs page's fields, without its in-memory number.
#[derive(Serialize, serde::Deserialize)]
struct Stored {
    time: String,
    level: String,
    target: String,
    message: String,
    fields: String,
    request_id: Option<String>,
}

fn file_name(day: NaiveDate) -> String {
    format!("lithium-{}.jsonl", day.format("%Y-%m-%d"))
}

fn day_of(name: &str) -> Option<NaiveDate> {
    let day = name.strip_prefix("lithium-")?.strip_suffix(".jsonl")?;
    NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()
}

struct Writer {
    dir: PathBuf,
    open: Option<(NaiveDate, io::BufWriter<File>)>,
}

impl Writer {
    fn new(dir: PathBuf) -> Self {
        Self { dir, open: None }
    }

    fn write(&mut self, line: &LogLine, today: NaiveDate) -> io::Result<()> {
        if self.open.as_ref().map(|(day, _)| *day) != Some(today) {
            self.flush();
            let file = OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.dir.join(file_name(today)))?;
            self.open = Some((today, io::BufWriter::new(file)));
            prune(&self.dir, today);
        }
        let stored = Stored {
            time: line.time.clone(),
            level: line.level.clone(),
            target: line.target.clone(),
            message: line.message.clone(),
            fields: line.fields.clone(),
            request_id: line.request_id.clone(),
        };
        let (_, out) = self.open.as_mut().expect("opened above");
        serde_json::to_writer(&mut *out, &stored)?;
        out.write_all(b"\n")
    }

    fn flush(&mut self) {
        if let Some((_, out)) = self.open.as_mut() {
            let _ = out.flush();
        }
    }
}

/// Deletes the day files of more than `KEPT_DAYS` before `today`.
fn prune(dir: &Path, today: NaiveDate) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if let Some(day) = name.to_str().and_then(day_of)
            && (today - day).num_days() >= KEPT_DAYS
        {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[derive(Debug, Serialize, utoipa::ToSchema)]
pub struct LogDay {
    /// `YYYY-MM-DD`, the server's local date.
    pub day: String,
    pub bytes: u64,
}

/// The days kept, newest first.
pub fn days(dir: &Path) -> Vec<LogDay> {
    let mut days: Vec<(NaiveDate, u64)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let day = entry.file_name().to_str().and_then(day_of)?;
            Some((day, entry.metadata().ok()?.len()))
        })
        .collect();
    days.sort_by_key(|d| std::cmp::Reverse(d.0));
    days.into_iter()
        .map(|(day, bytes)| LogDay {
            day: day.format("%Y-%m-%d").to_string(),
            bytes,
        })
        .collect()
}

/// A day's lines, oldest first, numbered from 1 (its last `MAX_READ`); none for a day not kept.
/// A broken line (a crash mid-write) is skipped.
pub fn read(dir: &Path, day: NaiveDate) -> io::Result<Vec<LogLine>> {
    let file = match File::open(dir.join(file_name(day))) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut lines = std::collections::VecDeque::new();
    for text in BufReader::new(file).lines() {
        let Ok(stored) = serde_json::from_str::<Stored>(&text?) else {
            continue;
        };
        if lines.len() == MAX_READ {
            lines.pop_front();
        }
        lines.push_back(stored);
    }
    Ok(lines
        .into_iter()
        .enumerate()
        .map(|(i, s)| LogLine {
            id: i as u64 + 1,
            time: s.time,
            level: s.level,
            target: s.target,
            message: s.message,
            fields: s.fields,
            request_id: s.request_id,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(message: &str) -> LogLine {
        LogLine {
            id: 0,
            time: "2026-12-25T21:00:00.000Z".into(),
            level: "WARN".into(),
            target: "lithium_server::playback".into(),
            message: message.into(),
            fields: "waited_ms=5000".into(),
            request_id: Some("abc".into()),
        }
    }

    fn day(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn one_file_per_day_read_back_numbered() {
        let dir = tempfile::tempdir().unwrap();
        let mut writer = Writer::new(dir.path().to_owned());
        writer.write(&line("evening"), day("2026-12-25")).unwrap();
        writer.write(&line("late"), day("2026-12-25")).unwrap();
        writer.write(&line("morning"), day("2026-12-26")).unwrap();
        writer.flush();
        let lines = read(dir.path(), day("2026-12-25")).unwrap();
        assert_eq!(
            lines
                .iter()
                .map(|l| (l.id, l.message.as_str()))
                .collect::<Vec<_>>(),
            [(1, "evening"), (2, "late")]
        );
        assert_eq!(lines[0].fields, "waited_ms=5000");
        assert_eq!(lines[0].request_id.as_deref(), Some("abc"));
        let listed: Vec<_> = days(dir.path()).into_iter().map(|d| d.day).collect();
        assert_eq!(listed, ["2026-12-26", "2026-12-25"]);
        assert!(read(dir.path(), day("2026-12-01")).unwrap().is_empty());
    }

    #[test]
    fn days_past_the_limit_are_deleted() {
        let dir = tempfile::tempdir().unwrap();
        for old in ["2026-12-11", "2026-12-12", "2026-12-13"] {
            fs::write(dir.path().join(file_name(day(old))), "").unwrap();
        }
        fs::write(dir.path().join("notes.txt"), "kept").unwrap();
        let mut writer = Writer::new(dir.path().to_owned());
        writer.write(&line("today"), day("2026-12-26")).unwrap();
        let listed: Vec<_> = days(dir.path()).into_iter().map(|d| d.day).collect();
        // 14 days kept, today included: the 13th is the oldest.
        assert_eq!(listed, ["2026-12-26", "2026-12-13"]);
        assert!(dir.path().join("notes.txt").exists());
    }

    #[test]
    fn a_broken_line_is_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let mut writer = Writer::new(dir.path().to_owned());
        writer.write(&line("before"), day("2026-12-25")).unwrap();
        writer.flush();
        let path = dir.path().join(file_name(day("2026-12-25")));
        let mut file = OpenOptions::new().append(true).open(&path).unwrap();
        file.write_all(b"{\"time\":\"2026-12-25T2").unwrap();
        file.write_all(b"\n").unwrap();
        writer.write(&line("after"), day("2026-12-25")).unwrap();
        writer.flush();
        let messages: Vec<_> = read(dir.path(), day("2026-12-25"))
            .unwrap()
            .into_iter()
            .map(|l| l.message)
            .collect();
        assert_eq!(messages, ["before", "after"]);
    }
}
