//! The server's recent warnings and errors, kept in memory for diagnostics (`GET /api/v1/diagnostics`).
//! A `tracing` layer next to the stdout one: nothing is written to disk.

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

/// How many lines are kept: the oldest go first.
pub const CAPACITY: usize = 500;
/// Long messages and field values are cut, so one noisy line can't fill a report.
const MAX_TEXT: usize = 2_000;

#[derive(Clone, Debug, Serialize, utoipa::ToSchema)]
pub struct LogLine {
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

#[derive(Default)]
pub struct LogBuffer {
    lines: Mutex<VecDeque<LogLine>>,
}

impl LogBuffer {
    fn push(&self, line: LogLine) {
        let mut lines = self.lines.lock().unwrap_or_else(|e| e.into_inner());
        if lines.len() == CAPACITY {
            lines.pop_front();
        }
        lines.push_back(line);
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

/// The process's buffer: `init_logging` runs before the app state exists.
pub fn global() -> &'static LogBuffer {
    static BUFFER: OnceLock<LogBuffer> = OnceLock::new();
    BUFFER.get_or_init(LogBuffer::default)
}

/// Keeps WARN and ERROR events in `buffer`.
pub struct BufferLayer {
    buffer: &'static LogBuffer,
}

impl BufferLayer {
    pub fn new(buffer: &'static LogBuffer) -> Self {
        Self { buffer }
    }
}

/// A span's `request_id` field, stored in its extensions.
struct RequestId(String);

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
        if let (Some(request_id), Some(span)) = (fields.request_id, ctx.span(id)) {
            span.extensions_mut().insert(RequestId(request_id));
        }
    }

    fn on_event(&self, event: &Event<'_>, ctx: Context<'_, S>) {
        let level = *event.metadata().level();
        if level > Level::WARN {
            return;
        }
        let mut fields = Fields::default();
        event.record(&mut fields);
        let request_id = fields.request_id.or_else(|| {
            ctx.event_scope(event)?
                .find_map(|span| span.extensions().get::<RequestId>().map(|r| r.0.clone()))
        });
        self.buffer.push(LogLine {
            time: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            level: level.to_string(),
            target: event.metadata().target().to_owned(),
            message: cut(fields.message),
            fields: cut(fields.rest),
            request_id,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tracing_subscriber::layer::SubscriberExt;

    fn leaked() -> &'static LogBuffer {
        Box::leak(Box::new(LogBuffer::default()))
    }

    #[test]
    fn keeps_warnings_and_errors_with_their_request() {
        let buffer = leaked();
        let subscriber = tracing_subscriber::registry().with(BufferLayer::new(buffer));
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
        let subscriber = tracing_subscriber::registry().with(BufferLayer::new(buffer));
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
}
