//! The server's recent log lines, kept in memory: its warnings and errors for diagnostics
//! (`GET /api/v1/diagnostics`), and every line from INFO up for the Logs page (`GET /api/v1/server/logs`).
//! `tracing` layers next to the stdout one; the same INFO+ lines also go to the day files
//! (`logfiles`).

use std::collections::VecDeque;
use std::fmt::Write as _;
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tracing::field::{Field, Visit};
use tracing::span::{Attributes, Id};
use tracing::{Event, Level, Subscriber};
use tracing_subscriber::Layer;
use tracing_subscriber::layer::Context;
use tracing_subscriber::registry::LookupSpan;

/// How many warnings and errors are kept: the oldest go first.
pub const CAPACITY: usize = 500;
/// How many lines of every level the Logs page can show.
pub const RECENT_CAPACITY: usize = 5_000;
/// Long messages and field values are cut, so one noisy line can't fill a report.
const MAX_TEXT: usize = 2_000;

#[derive(Clone, Debug, Serialize, utoipa::ToSchema)]
pub struct LogLine {
    /// Counts up from 1 in its buffer: what a reader has already seen.
    pub id: u64,
    /// RFC 3339, UTC.
    pub time: String,
    pub level: String,
    pub target: String,
    pub message: String,
    /// Other fields of the event, `name=value` separated by spaces.
    pub fields: String,
    /// The `x-request-id` of the request it happened in, if any.
    pub request_id: Option<String>,
}

pub struct LogBuffer {
    lines: Mutex<VecDeque<LogLine>>,
    capacity: usize,
    /// The least severe level kept.
    level: Level,
    /// Whether lines also carry their spans' fields (a request's method and path): not in what
    /// diagnostics send away.
    spans: bool,
}

impl LogBuffer {
    pub fn new(capacity: usize, level: Level, spans: bool) -> Self {
        Self {
            lines: Mutex::default(),
            capacity,
            level,
            spans,
        }
    }

    fn push(&self, mut line: LogLine) {
        let mut lines = self.lines.lock().unwrap_or_else(|e| e.into_inner());
        line.id = lines.back().map_or(1, |l| l.id + 1);
        if lines.len() == self.capacity {
            lines.pop_front();
        }
        lines.push_back(line);
    }

    /// The lines after line `id`, oldest first (all of them for 0).
    pub fn after(&self, id: u64) -> Vec<LogLine> {
        let lines = self.lines.lock().unwrap_or_else(|e| e.into_inner());
        lines.iter().filter(|l| l.id > id).cloned().collect()
    }

    /// The last `n` lines, oldest first.
    pub fn last(&self, n: usize) -> Vec<LogLine> {
        let lines = self.lines.lock().unwrap_or_else(|e| e.into_inner());
        lines
            .iter()
            .skip(lines.len().saturating_sub(n))
            .cloned()
            .collect()
    }
}

/// The process's warnings and errors: `init_logging` runs before the app state exists.
pub fn global() -> &'static LogBuffer {
    static BUFFER: OnceLock<LogBuffer> = OnceLock::new();
    BUFFER.get_or_init(|| LogBuffer::new(CAPACITY, Level::WARN, false))
}

/// The process's lines from INFO up, for the Logs page.
pub fn recent() -> &'static LogBuffer {
    static BUFFER: OnceLock<LogBuffer> = OnceLock::new();
    BUFFER.get_or_init(|| LogBuffer::new(RECENT_CAPACITY, Level::INFO, true))
}

/// Keeps the events in each buffer whose level they reach. One layer for every buffer: a span's
/// request id is stored once.
pub struct BufferLayer {
    buffers: Vec<&'static LogBuffer>,
}

impl BufferLayer {
    pub fn new(buffers: &[&'static LogBuffer]) -> Self {
        Self {
            buffers: buffers.to_vec(),
        }
    }
}

/// A span's `request_id` field, stored in its extensions.
struct RequestId(String);
/// A span's other fields, `name=value` separated by spaces, stored in its extensions.
struct SpanFields(String);

fn cut(mut s: String) -> String {
    if s.len() > MAX_TEXT {
        let end = (0..=MAX_TEXT)
            .rev()
            .find(|&i| s.is_char_boundary(i))
            .unwrap_or(0);
        s.truncate(end);
        s.push('…');
    }
    s
}

#[derive(Default)]
struct Fields {
    message: String,
    rest: String,
    request_id: Option<String>,
}

impl Visit for Fields {
    fn record_str(&mut self, field: &Field, value: &str) {
        match field.name() {
            "message" => self.message = value.to_owned(),
            "request_id" => self.request_id = Some(value.to_owned()),
            name => {
                let _ = write!(
                    self.rest,
                    "{}{name}={value:?}",
                    if self.rest.is_empty() { "" } else { " " }
                );
            }
        }
    }

    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        match field.name() {
            "message" => self.message = format!("{value:?}"),
            // `%id` arrives as Debug of a Display wrapper: no quotes.
            "request_id" => self.request_id = Some(format!("{value:?}")),
            name => {
                let _ = write!(
                    self.rest,
                    "{}{name}={value:?}",
                    if self.rest.is_empty() { "" } else { " " }
                );
            }
        }
    }
}

impl<S> Layer<S> for BufferLayer
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn on_new_span(&self, attrs: &Attributes<'_>, id: &Id, ctx: Context<'_, S>) {
        let mut fields = Fields::default();
        attrs.record(&mut fields);
        let Some(span) = ctx.span(id) else { return };
        let mut extensions = span.extensions_mut();
        if let Some(request_id) = fields.request_id {
            extensions.insert(RequestId(request_id));
        }
        if !fields.rest.is_empty() {
            extensions.insert(SpanFields(fields.rest));
        }
    }

    fn on_event(&self, event: &Event<'_>, ctx: Context<'_, S>) {
        let level = *event.metadata().level();
        if self.buffers.iter().all(|b| level > b.level) {
            return;
        }
        let mut fields = Fields::default();
        event.record(&mut fields);
        let request_id = fields.request_id.or_else(|| {
            ctx.event_scope(event)?
                .find_map(|span| span.extensions().get::<RequestId>().map(|r| r.0.clone()))
        });
        // The spans' fields, outermost first, then the event's own.
        let mut with_spans: Vec<String> = ctx
            .event_scope(event)
            .into_iter()
            .flat_map(|scope| scope.from_root())
            .filter_map(|span| span.extensions().get::<SpanFields>().map(|f| f.0.clone()))
            .collect();
        with_spans.push(fields.rest.clone());
        let with_spans = cut(with_spans.join(" ").trim().to_owned());
        let line = LogLine {
            id: 0,
            time: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            level: level.to_string(),
            target: event.metadata().target().to_owned(),
            message: cut(fields.message),
            fields: cut(fields.rest),
            request_id,
        };
        if level <= Level::INFO {
            crate::logfiles::send(&LogLine {
                fields: with_spans.clone(),
                ..line.clone()
            });
        }
        for buffer in self.buffers.iter().filter(|b| level <= b.level) {
            let mut line = line.clone();
            if buffer.spans {
                line.fields = with_spans.clone();
            }
            buffer.push(line);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tracing_subscriber::layer::SubscriberExt;

    fn leaked() -> &'static LogBuffer {
        Box::leak(Box::new(LogBuffer::new(CAPACITY, Level::WARN, false)))
    }

    #[test]
    fn keeps_warnings_and_errors_with_their_request() {
        let buffer = leaked();
        let subscriber = tracing_subscriber::registry().with(BufferLayer::new(&[buffer]));
        tracing::subscriber::with_default(subscriber, || {
            tracing::info!("ignored");
            let span = tracing::info_span!("request", request_id = %"abc-123");
            let _in = span.enter();
            tracing::warn!(path = "/x", "slow disk");
            tracing::error!("broken");
        });
        let lines = buffer.last(10);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].level, "WARN");
        assert_eq!(lines[0].message, "slow disk");
        assert_eq!(lines[0].fields, "path=\"/x\"");
        assert_eq!(lines[0].request_id.as_deref(), Some("abc-123"));
        assert_eq!(lines[1].level, "ERROR");
    }

    #[test]
    fn drops_the_oldest_past_capacity_and_cuts_long_text() {
        let buffer = leaked();
        let subscriber = tracing_subscriber::registry().with(BufferLayer::new(&[buffer]));
        tracing::subscriber::with_default(subscriber, || {
            for i in 0..CAPACITY + 3 {
                tracing::warn!("line {i}");
            }
            tracing::warn!("{}", "é".repeat(MAX_TEXT));
        });
        let lines = buffer.last(CAPACITY + 10);
        assert_eq!(lines.len(), CAPACITY);
        assert_eq!(lines[0].message, "line 4");
        let long = &lines.last().unwrap().message;
        assert!(long.len() <= MAX_TEXT + '…'.len_utf8() && long.ends_with('…'));
        assert_eq!(buffer.last(2).len(), 2);
    }

    #[test]
    fn an_info_buffer_numbers_its_lines_for_readers() {
        let buffer: &'static LogBuffer = Box::leak(Box::new(LogBuffer::new(3, Level::INFO, true)));
        let subscriber = tracing_subscriber::registry().with(BufferLayer::new(&[buffer]));
        tracing::subscriber::with_default(subscriber, || {
            tracing::debug!("too chatty");
            let span = tracing::info_span!("request", method = "GET", request_id = %"abc");
            let _in = span.enter();
            for i in 0..4 {
                tracing::info!(n = i, "line {i}");
            }
        });
        let all = buffer.after(0);
        assert_eq!(all.iter().map(|l| l.id).collect::<Vec<_>>(), [2, 3, 4]);
        assert_eq!(all[0].message, "line 1");
        assert_eq!(all[0].fields, "method=\"GET\" n=1");
        assert_eq!(all[0].request_id.as_deref(), Some("abc"));
        assert_eq!(buffer.after(3).len(), 1);
        assert!(buffer.after(4).is_empty());
    }
}
