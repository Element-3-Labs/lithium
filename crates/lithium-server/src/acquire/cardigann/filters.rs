//! Field filters: the fixed table site definitions may use. An unknown filter, or a regular
//! expression that doesn't compile, makes the definition unsupported. Patterns run on
//! fancy-regex, so lookaround and backreferences work as in .NET.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use anyhow::{Context as _, Result, anyhow, bail};
use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc};
use regex::Regex;

use super::template::{self, Context};

/// The filters this engine runs.
pub const KNOWN: &[&str] = &[
    "re_replace",
    "replace",
    "append",
    "prepend",
    "regexp",
    "split",
    "trim",
    "tolower",
    "toupper",
    "urldecode",
    "urlencode",
    "htmldecode",
    "querystring",
    "dateparse",
    "timeparse",
    "timeago",
    "fuzzytime",
    "diacritics",
    "validfilename",
    "validate",
    "andmatch",
    "strdump",
    "base64decode",
];

static REGEXES: LazyLock<Mutex<HashMap<String, fancy_regex::Regex>>> =
    LazyLock::new(Default::default);

/// Compiles a .NET-flavoured pattern (as definitions write them), with a size limit.
pub fn regex(pattern: &str) -> Result<fancy_regex::Regex> {
    if let Some(re) = REGEXES.lock().expect("regexes").get(pattern) {
        return Ok(re.clone());
    }
    // .NET names Unicode blocks `IsX`; Rust names scripts `X` (CJK ideographs are Han).
    let rust = pattern
        .replace("\\p{IsCJKUnifiedIdeographs}", "\\p{Han}")
        .replace("\\p{Is", "\\p{");
    let re = fancy_regex::RegexBuilder::new(&rust)
        .delegate_size_limit(1 << 20)
        .build()
        .with_context(|| format!("unsupported regular expression `{pattern}`"))?;
    let mut cache = REGEXES.lock().expect("regexes");
    if cache.len() > 4096 {
        cache.clear();
    }
    cache.insert(pattern.to_owned(), re.clone());
    Ok(re)
}

/// A .NET replacement (`$1abc`) in Rust's form (`${1}abc`).
pub fn replacement(text: &str) -> String {
    static GROUP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\$(\d+)").expect("static"));
    GROUP.replace_all(text, "$${${1}}").into_owned()
}

/// Checks a filter can run: known, with its patterns compiling.
pub fn validate(name: &str, args: &[String]) -> Result<()> {
    if !KNOWN.contains(&name) {
        bail!("unsupported filter `{name}`");
    }
    if matches!(name, "re_replace" | "regexp") {
        regex(args.first().map_or("", String::as_str))?;
    }
    Ok(())
}

/// Runs one filter on `value`. Arguments may hold templates (e.g. `prepend`).
pub fn apply(name: &str, args: &[String], value: &str, ctx: &Context) -> Result<String> {
    let arg = |i: usize| args.get(i).map_or("", String::as_str);
    Ok(match name {
        "re_replace" => regex(arg(0))?
            .try_replacen(value, 0, replacement(arg(1)).as_str())?
            .into_owned(),
        "replace" => value.replace(arg(0), arg(1)),
        "append" => format!("{value}{}", template::render(arg(0), ctx)?),
        "prepend" => format!("{}{value}", template::render(arg(0), ctx)?),
        "regexp" => regex(arg(0))?
            .captures(value)?
            .map(|c| {
                c.get(1)
                    .or_else(|| c.get(0))
                    .map_or("", |m| m.as_str())
                    .to_owned()
            })
            .unwrap_or_default(),
        "split" => {
            let parts: Vec<&str> = value.split(arg(0)).collect();
            let index: i64 = arg(1).trim().parse().unwrap_or(0);
            let index = if index < 0 {
                parts.len() as i64 + index
            } else {
                index
            };
            usize::try_from(index)
                .ok()
                .and_then(|i| parts.get(i))
                .copied()
                .unwrap_or("")
                .to_owned()
        }
        "trim" if arg(0).is_empty() => value.trim().to_owned(),
        "trim" => value.trim_matches(|c| arg(0).contains(c)).to_owned(),
        "tolower" => value.to_lowercase(),
        "toupper" => value.to_uppercase(),
        "urldecode" => percent_encoding::percent_decode_str(&value.replace('+', " "))
            .decode_utf8_lossy()
            .into_owned(),
        "urlencode" => form_encode(value),
        "htmldecode" => html_decode(value),
        "querystring" => query_param(value, arg(0)),
        "dateparse" | "timeparse" => layout_date(value.trim(), arg(0))
            .map(rfc3339)
            .unwrap_or_default(),
        "timeago" => time_ago(value).map(rfc3339).unwrap_or_default(),
        "fuzzytime" => fuzzy_time(value).map(rfc3339).unwrap_or_default(),
        "diacritics" => strip_diacritics(value),
        "validfilename" => value
            .chars()
            .filter(|c| !"<>:\"/\\|?*".contains(*c) && !c.is_control())
            .collect(),
        "validate" => {
            let allowed: Vec<String> = arg(0).split(',').map(|w| w.trim().to_lowercase()).collect();
            value
                .split([',', '|', '/'])
                .map(str::trim)
                .filter(|w| allowed.contains(&w.to_lowercase()))
                .collect::<Vec<_>>()
                .join(", ")
        }
        "base64decode" => {
            use base64::Engine;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(value.trim())
                .map_err(|e| anyhow!("base64: {e}"))?;
            String::from_utf8_lossy(&bytes).into_owned()
        }
        // Row-level (handled by the search) or diagnostics only.
        "andmatch" | "strdump" => value.to_owned(),
        _ => bail!("unsupported filter `{name}`"),
    })
}

pub fn form_encode(value: &str) -> String {
    percent_encoding::utf8_percent_encode(value, percent_encoding::NON_ALPHANUMERIC)
        .to_string()
        .replace("%20", "+")
        .replace("%2D", "-")
        .replace("%2E", ".")
        .replace("%5F", "_")
        .replace("%7E", "~")
}

fn query_param(value: &str, name: &str) -> String {
    let query = value.split_once('?').map_or(value, |(_, q)| q);
    let query = query.split('#').next().unwrap_or_default();
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == name {
            return percent_encoding::percent_decode_str(&v.replace('+', " "))
                .decode_utf8_lossy()
                .into_owned();
        }
    }
    String::new()
}

pub fn html_decode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i..];
        let Some(end) = after.find(';').filter(|e| *e <= 10) else {
            out.push('&');
            rest = &after[1..];
            continue;
        };
        let entity = &after[1..end];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" | "#39" => Some('\''),
            "nbsp" => Some('\u{a0}'),
            _ => entity
                .strip_prefix("#x")
                .or_else(|| entity.strip_prefix("#X"))
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| entity.strip_prefix('#').and_then(|d| d.parse().ok()))
                .and_then(char::from_u32),
        };
        match decoded {
            Some(c) => {
                out.push(c);
                rest = &after[end + 1..];
            }
            None => {
                out.push('&');
                rest = &after[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn strip_diacritics(value: &str) -> String {
    use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};
    value.nfd().filter(|c| !is_combining_mark(*c)).collect()
}

pub fn rfc3339(at: DateTime<Utc>) -> String {
    at.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// Parses a date by a layout, as definitions write them: Go's (`2006-01-02 15:04:05`, always with
/// digits) or .NET's (`yyyy-MM-dd HH:mm:ss zzz`, never with any).
fn layout_date(value: &str, layout: &str) -> Option<DateTime<Utc>> {
    let format = if layout.chars().any(|c| c.is_ascii_digit()) {
        go_format(layout)
    } else {
        dotnet_format(layout)
    };
    parse_date(value, format)
}

/// A .NET custom date format in chrono's.
fn dotnet_format(layout: &str) -> String {
    // Longest first; chrono's numeric fields take one or two digits when parsing.
    const TOKENS: &[(&str, &str)] = &[
        ("yyyy", "%Y"),
        ("yy", "%y"),
        ("MMMM", "%B"),
        ("MMM", "%b"),
        ("MM", "%m"),
        ("M", "%m"),
        ("dddd", "%A"),
        ("ddd", "%a"),
        ("dd", "%d"),
        ("d", "%d"),
        ("HH", "%H"),
        ("H", "%H"),
        ("hh", "%I"),
        ("h", "%I"),
        ("mm", "%M"),
        ("m", "%M"),
        ("ss", "%S"),
        ("s", "%S"),
        ("fff", "%.3f"),
        ("tt", "%p"),
        ("zzz", "%z"),
        ("zz", "%z"),
        ("z", "%z"),
    ];
    let mut format = String::new();
    let mut rest = layout;
    'outer: while let Some(c) = rest.chars().next() {
        // 'literal' text and \x escapes.
        if c == '\'' {
            let quoted = &rest[1..];
            let (literal, after) = quoted.split_once('\'').unwrap_or((quoted, ""));
            format.push_str(&literal.replace('%', "%%"));
            rest = after;
            continue;
        }
        if c == '\\' && rest.len() > 1 {
            let next = rest[1..].chars().next().expect("len > 1");
            format.push(next);
            rest = &rest[1 + next.len_utf8()..];
            continue;
        }
        for (token, chrono) in TOKENS {
            if let Some(after) = rest.strip_prefix(token) {
                format.push_str(chrono);
                rest = after;
                continue 'outer;
            }
        }
        if c == '%' {
            format.push_str("%%");
        } else {
            format.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    format
}

/// A Go layout in chrono's format.
fn go_format(layout: &str) -> String {
    const TOKENS: &[(&str, &str)] = &[
        ("January", "%B"),
        ("Monday", "%A"),
        ("2006", "%Y"),
        // chrono's `%z` takes "+0000" and "+00:00" alike, as .NET's `zzz` does (feeds send both).
        ("-07:00", "%z"),
        ("Z07:00", "%z"),
        ("-0700", "%z"),
        ("Jan", "%b"),
        ("Mon", "%a"),
        ("MST", "%Z"),
        (".000", "%.3f"),
        (".999", "%.f"),
        ("01", "%m"),
        ("02", "%d"),
        ("_2", "%e"),
        ("06", "%y"),
        ("15", "%H"),
        ("03", "%I"),
        ("04", "%M"),
        ("05", "%S"),
        ("PM", "%p"),
        ("pm", "%P"),
        ("1", "%m"),
        ("2", "%d"),
        ("3", "%I"),
        ("4", "%M"),
        ("5", "%S"),
    ];
    let mut format = String::new();
    let mut rest = layout;
    'outer: while !rest.is_empty() {
        for (go, chrono) in TOKENS {
            if let Some(after) = rest.strip_prefix(go) {
                format.push_str(chrono);
                rest = after;
                continue 'outer;
            }
        }
        let c = rest.chars().next().expect("non-empty");
        if c == '%' {
            format.push_str("%%");
        } else {
            format.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    format
}

/// Parses `value` by a chrono format; without a year, this year's.
fn parse_date(value: &str, format: String) -> Option<DateTime<Utc>> {
    let has_year = format.contains("%Y") || format.contains("%y");
    let (value, format) = if has_year {
        (value.to_owned(), format)
    } else {
        (
            format!("{} {value}", Utc::now().year()),
            format!("%Y {format}"),
        )
    };
    if let Ok(at) = DateTime::parse_from_str(&value, &format) {
        return Some(at.with_timezone(&Utc));
    }
    if let Ok(at) = NaiveDateTime::parse_from_str(&value, &format) {
        return Some(Utc.from_utc_datetime(&at));
    }
    NaiveDate::parse_from_str(&value, &format)
        .ok()
        .map(|d| Utc.from_utc_datetime(&d.and_time(NaiveTime::MIN)))
}

/// "3 hours ago", "1 day, 2 hours ago", "just now".
fn time_ago(value: &str) -> Option<DateTime<Utc>> {
    let text = value.to_lowercase().replace(',', " ").replace("ago", " ");
    let text = text.trim();
    if text.is_empty() || text == "now" || text == "just now" {
        return Some(Utc::now());
    }
    let words: Vec<&str> = text.split_whitespace().collect();
    let mut total = Duration::zero();
    let mut found = false;
    let mut i = 0;
    while i < words.len() {
        let (amount, unit) = match words[i].parse::<f64>() {
            Ok(n) if i + 1 < words.len() => (n, words[i + 1]),
            _ => {
                // "5min", "2h"
                let split = words[i]
                    .find(|c: char| !c.is_ascii_digit() && c != '.')
                    .unwrap_or(words[i].len());
                match words[i][..split].parse::<f64>() {
                    Ok(n) => (n, &words[i][split..]),
                    Err(_) => {
                        i += 1;
                        continue;
                    }
                }
            }
        };
        let seconds = match unit.trim_end_matches('s') {
            "sec" | "second" | "s" => 1.0,
            "min" | "minute" | "m" => 60.0,
            "hr" | "hour" | "h" => 3600.0,
            "day" | "d" => 86_400.0,
            "week" | "w" | "wk" => 604_800.0,
            "month" | "mo" => 2_592_000.0,
            "year" | "yr" | "y" => 31_536_000.0,
            _ => {
                i += 1;
                continue;
            }
        };
        total += Duration::seconds((amount * seconds) as i64);
        found = true;
        i += if words[i].parse::<f64>().is_ok() {
            2
        } else {
            1
        };
    }
    found.then(|| Utc::now() - total)
}

/// "Today 12:30", "Yesterday at 10:00", or any date [`parse_any`] reads.
fn fuzzy_time(value: &str) -> Option<DateTime<Utc>> {
    let lower = value.trim().to_lowercase();
    for (word, days) in [("today", 0), ("yesterday", 1)] {
        if let Some(rest) = lower.strip_prefix(word) {
            let rest = rest.trim().trim_start_matches("at").trim();
            let time = NaiveTime::parse_from_str(rest, "%H:%M")
                .or_else(|_| NaiveTime::parse_from_str(rest, "%H:%M:%S"))
                .unwrap_or(NaiveTime::MIN);
            let day = Utc::now().date_naive() - Duration::days(days);
            return Some(Utc.from_utc_datetime(&day.and_time(time)));
        }
    }
    parse_any(value)
}

/// A date in any of the common forms sites print: Unix seconds, RFC 3339 or 2822, ISO dates with
/// or without a time, or "… ago".
pub fn parse_any(value: &str) -> Option<DateTime<Utc>> {
    let v = value.trim();
    if v.is_empty() {
        return None;
    }
    if let Ok(seconds) = v.parse::<i64>() {
        // Milliseconds when too large to be seconds.
        let seconds = if seconds > 100_000_000_000 {
            seconds / 1000
        } else {
            seconds
        };
        return Utc.timestamp_opt(seconds, 0).single();
    }
    if let Ok(at) = DateTime::parse_from_rfc3339(v) {
        return Some(at.with_timezone(&Utc));
    }
    if let Ok(at) = DateTime::parse_from_rfc2822(v) {
        return Some(at.with_timezone(&Utc));
    }
    for format in [
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%d/%m/%Y %H:%M",
        "%d.%m.%Y %H:%M",
    ] {
        if let Ok(at) = NaiveDateTime::parse_from_str(v, format) {
            return Some(Utc.from_utc_datetime(&at));
        }
    }
    for format in ["%Y-%m-%d", "%d/%m/%Y", "%d.%m.%Y", "%b %d, %Y", "%d %b %Y"] {
        if let Ok(d) = NaiveDate::parse_from_str(v, format) {
            return Some(Utc.from_utc_datetime(&d.and_time(NaiveTime::MIN)));
        }
    }
    if v.to_lowercase().contains("ago") {
        return time_ago(v);
    }
    None
}

/// "1.4 GB", "700 MiB", "1,234 KB", or plain bytes.
pub fn parse_size(value: &str) -> Option<i64> {
    let v = value.trim().replace(',', "").replace('\u{a0}', " ");
    let split = v
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(v.len());
    let number: f64 = v[..split].trim().parse().ok()?;
    let unit = v[split..].trim().to_lowercase();
    let factor: f64 = match unit
        .trim_end_matches("bytes")
        .trim_end_matches('b')
        .trim_end_matches('i')
    {
        "" => 1.0,
        "k" | "kilo" => 1024.0,
        "m" | "mega" => 1024.0 * 1024.0,
        "g" | "giga" => 1024.0 * 1024.0 * 1024.0,
        "t" | "tera" => 1024.0_f64.powi(4),
        "p" => 1024.0_f64.powi(5),
        _ => return None,
    };
    Some((number * factor) as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(name: &str, args: &[&str], value: &str) -> String {
        let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        apply(name, &args, value, &Context::default()).unwrap()
    }

    #[test]
    fn text_filters() {
        assert_eq!(
            run(
                "re_replace",
                &["(?i)\\bSeason[\\s\\.]+(\\d)\\b", "S0$1"],
                "Show Season 2"
            ),
            "Show S02"
        );
        assert_eq!(
            run("re_replace", &["- (\\w+)$", "-$1x"], "Title - GRP"),
            "Title -GRPx"
        );
        assert_eq!(run("replace", &["[", ""], "[HD] Film"), "HD] Film");
        assert_eq!(run("regexp", &["id=(\\d+)"], "/t?id=42&x"), "42");
        assert_eq!(run("regexp", &["nope(\\d)"], "abc"), "");
        // Lookaround, as definitions write it (.NET).
        let multi = "(?i)\\b(MULTI(?!.*(?:FRENCH|ENGLISH)))\\b";
        assert_eq!(
            run("re_replace", &[multi, "MULTi.FRENCH"], "Film MULTI 1080p"),
            "Film MULTi.FRENCH 1080p"
        );
        assert_eq!(
            run("re_replace", &[multi, "x"], "Film MULTI FRENCH"),
            "Film MULTI FRENCH"
        );
        assert_eq!(run("regexp", &["(?<=id=)(\\d+)"], "/t?id=42"), "42");
        assert_eq!(run("split", &["/", "-1"], "a/b/c"), "c");
        assert_eq!(run("split", &["/", "1"], "a/b/c"), "b");
        assert_eq!(run("trim", &[], "  x  "), "x");
        assert_eq!(run("trim", &["[]"], "[x]"), "x");
        assert_eq!(
            run("querystring", &["id"], "/details.php?id=7&name=a+b"),
            "7"
        );
        assert_eq!(run("urldecode", &[], "a%20b+c"), "a b c");
        assert_eq!(run("urlencode", &[], "a b&c"), "a+b%26c");
        assert_eq!(
            run("htmldecode", &[], "Tom &amp; Jerry &#39;s &#x41;"),
            "Tom & Jerry 's A"
        );
        assert_eq!(run("diacritics", &["replace"], "Amélie à"), "Amelie a");
        assert_eq!(
            run("validate", &["action, drama"], "Action, Comedy, Drama"),
            "Action, Drama"
        );
        assert_eq!(run("append", &["!"], "hi"), "hi!");
        assert_eq!(run("validfilename", &[], "a:b?c"), "abc");
    }

    #[test]
    fn dates() {
        assert_eq!(
            run("dateparse", &["2006-01-02 15:04:05"], "2024-03-05 07:08:09"),
            "2024-03-05T07:08:09Z"
        );
        assert_eq!(
            run("dateparse", &["02 Jan 2006"], "05 Mar 2024"),
            "2024-03-05T00:00:00Z"
        );
        assert_eq!(
            run("dateparse", &["01/02/06 15:04"], "03/05/24 07:08"),
            "2024-03-05T07:08:00Z"
        );
        assert!(run("dateparse", &["Jan 2 15:04"], "Mar 5 07:08").ends_with("-03-05T07:08:00Z"));
        assert_eq!(run("dateparse", &["2006"], "not a date"), "");
        // .NET layouts, as most definitions write them; offsets with or without a colon.
        let rfc = "ddd, dd MMM yyyy HH:mm:ss zzz";
        assert_eq!(
            run("dateparse", &[rfc], "Sun, 18 Jan 2026 04:05:41 +0000"),
            "2026-01-18T04:05:41Z"
        );
        assert_eq!(
            run(
                "dateparse",
                &["yyyy-MM-dd HH:mm:ss zzz"],
                "2024-03-05 07:08:09 +02:00"
            ),
            "2024-03-05T05:08:09Z"
        );
        assert_eq!(
            run(
                "dateparse",
                &["MM/dd/yyyy HH:mm:ss zzz"],
                "03/05/2024 07:08:09 -0100"
            ),
            "2024-03-05T08:08:09Z"
        );
        assert_eq!(
            run("dateparse", &["dd.MM.yyyy"], "05.03.2024"),
            "2024-03-05T00:00:00Z"
        );
        assert_eq!(
            run("dateparse", &["MMM d yyyy hh:mm tt"], "Mar 5 2024 07:08 PM"),
            "2024-03-05T19:08:00Z"
        );
        assert_eq!(run("dateparse", &["yyyy'T'HH"], "2024T07"), "");
        let ago = time_ago("3 hours ago").unwrap();
        assert!((Utc::now() - ago - Duration::hours(3)).num_seconds().abs() < 5);
        let ago = time_ago("1 day, 2 hours ago").unwrap();
        assert!((Utc::now() - ago - Duration::hours(26)).num_seconds().abs() < 5);
        assert!(fuzzy_time("Yesterday 10:00").is_some());
        assert_eq!(
            parse_any("1700000000").map(rfc3339).unwrap(),
            "2023-11-14T22:13:20Z"
        );
        assert_eq!(
            parse_any("2024-03-05").map(rfc3339).unwrap(),
            "2024-03-05T00:00:00Z"
        );
        assert!(parse_any("whenever").is_none());
    }

    #[test]
    fn sizes() {
        assert_eq!(parse_size("1.5 GB"), Some(1_610_612_736));
        assert_eq!(parse_size("700 MiB"), Some(734_003_200));
        assert_eq!(parse_size("1,024 KB"), Some(1_048_576));
        assert_eq!(parse_size("123456"), Some(123_456));
        assert_eq!(parse_size("big"), None);
    }

    #[test]
    fn validation() {
        assert!(validate("re_replace", &["(\\d+)".into()]).is_ok());
        assert!(validate("re_replace", &["(?<=x)y".into()]).is_ok());
        assert!(validate("re_replace", &["(unclosed".into()]).is_err());
        assert!(validate("re_replace", &["\\p{IsCJKUnifiedIdeographs}".into()]).is_ok());
        assert!(validate("magic", &[]).is_err());
    }
}
