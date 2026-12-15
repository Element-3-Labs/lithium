//! Finer parental controls, on top of the age limit: titles hidden by tag (or only tagged ones
//! shown), and viewing hours outside which nothing plays.

use chrono::{Datelike, Timelike};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::auth::User;
use crate::error::ApiError;

const MAX_WINDOWS: usize = 14;
const MAX_TAGS: usize = 50;
const MAX_TAG: usize = 100;

/// Hours someone may watch: on `days` (1 Monday to 7 Sunday), from `from` to `to` (`HH:MM`; `to`
/// may be `24:00`, and before `from` it runs past midnight into the next day).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Window {
    pub days: Vec<u8>,
    pub from: String,
    pub to: String,
}

/// A profile's tag limits and viewing hours, as sent, stored and synced.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Limits {
    #[serde(default)]
    pub blocked_tags: Vec<String>,
    #[serde(default)]
    pub allowed_tags: Option<Vec<String>>,
    #[serde(default)]
    pub schedule: Option<Vec<Window>>,
}

impl Limits {
    /// Cleans the tags and checks the hours.
    pub fn checked(self) -> Result<Self, ApiError> {
        if let Some(windows) = &self.schedule {
            check_schedule(windows)?;
        }
        Ok(Self {
            blocked_tags: clean_tags(&self.blocked_tags)?,
            allowed_tags: self.allowed_tags.as_deref().map(clean_tags).transpose()?,
            schedule: self.schedule,
        })
    }
}

/// Minutes since midnight of `HH:MM` (up to `24:00`).
fn minutes(time: &str) -> Option<u32> {
    let (h, m) = time.split_once(':')?;
    if h.len() != 2 || m.len() != 2 {
        return None;
    }
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    ((h < 24 && m < 60) || (h == 24 && m == 0)).then_some(h * 60 + m)
}

/// Checks a person's viewing hours as sent.
pub fn check_schedule(windows: &[Window]) -> Result<(), ApiError> {
    if windows.len() > MAX_WINDOWS {
        return Err(ApiError::BadRequest(format!(
            "schedule: at most {MAX_WINDOWS} periods"
        )));
    }
    for w in windows {
        if w.days.is_empty() || w.days.iter().any(|d| !(1..=7).contains(d)) {
            return Err(ApiError::BadRequest(
                "schedule: days are 1 (Monday) to 7 (Sunday)".into(),
            ));
        }
        let (Some(from), Some(to)) = (minutes(&w.from), minutes(&w.to)) else {
            return Err(ApiError::BadRequest("schedule: times are HH:MM".into()));
        };
        if from == to || from == 24 * 60 {
            return Err(ApiError::BadRequest(
                "schedule: a period needs a start before its end".into(),
            ));
        }
    }
    Ok(())
}

/// Tags as stored: trimmed, without blanks or repeats (letter case ignored).
pub fn clean_tags(tags: &[String]) -> Result<Vec<String>, ApiError> {
    let mut out: Vec<String> = Vec::new();
    for tag in tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        if tag.chars().count() > MAX_TAG || tag.chars().any(char::is_control) {
            return Err(ApiError::BadRequest(format!(
                "tags: at most {MAX_TAG} characters each"
            )));
        }
        if !out.iter().any(|t| t.eq_ignore_ascii_case(tag)) {
            out.push(tag.to_owned());
        }
    }
    if out.len() > MAX_TAGS {
        return Err(ApiError::BadRequest(format!("tags: at most {MAX_TAGS}")));
    }
    Ok(out)
}

/// Whether `windows` allow watching on `day` (1 Monday … 7 Sunday) at `minute` past midnight.
fn allowed_at(windows: &[Window], day: u8, minute: u32) -> bool {
    let yesterday = if day == 1 { 7 } else { day - 1 };
    windows.iter().any(|w| {
        let (Some(from), Some(to)) = (minutes(&w.from), minutes(&w.to)) else {
            return false;
        };
        if from < to {
            w.days.contains(&day) && from <= minute && minute < to
        } else {
            // Past midnight: the evening of a day in `days`, or the small hours after it.
            (w.days.contains(&day) && minute >= from)
                || (w.days.contains(&yesterday) && minute < to)
        }
    })
}

/// Refuses playback outside `user`'s viewing hours (the server's local time), saying when it's allowed.
pub fn may_play_now(user: &User) -> Result<(), ApiError> {
    let Some(windows) = &user.schedule else {
        return Ok(());
    };
    let now = chrono::Local::now();
    if allowed_at(
        windows,
        now.weekday().number_from_monday() as u8,
        now.hour() * 60 + now.minute(),
    ) {
        return Ok(());
    }
    Err(ApiError::Rejected(
        axum::http::StatusCode::FORBIDDEN,
        format!(
            "Watching isn’t allowed right now. Allowed: {}.",
            describe(windows)
        ),
    ))
}

/// "Mon–Fri 16:00–20:00, Sat 09:00–21:00"; "never" without any period.
pub fn describe(windows: &[Window]) -> String {
    const NAMES: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    if windows.is_empty() {
        return "never".into();
    }
    windows
        .iter()
        .map(|w| {
            let mut days = w.days.clone();
            days.sort_unstable();
            days.dedup();
            // Consecutive days as a range.
            let mut parts: Vec<String> = Vec::new();
            let mut i = 0;
            while i < days.len() {
                let mut j = i;
                while j + 1 < days.len() && days[j + 1] == days[j] + 1 {
                    j += 1;
                }
                let name = |d: u8| NAMES[usize::from(d.clamp(1, 7) - 1)];
                parts.push(match j - i {
                    0 => name(days[i]).to_owned(),
                    1 => format!("{}, {}", name(days[i]), name(days[j])),
                    _ => format!("{}–{}", name(days[i]), name(days[j])),
                });
                i = j + 1;
            }
            format!("{} {}–{}", parts.join(", "), w.from, w.to)
        })
        .collect::<Vec<_>>()
        .join("; ")
}

/// A SQL string literal of `text`.
fn literal(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// SQL condition on item `item` for `user`'s limits: the age limit, and tags (a title's own, or
/// its show's or album's). Blocked tags hide titles everywhere; an allow-list shows only the movies
/// and shows tagged with one of them (music and other videos stay governed by library access).
pub fn limits_filter(item: &str, user: &User) -> String {
    let age = crate::library::age_filter(item, user.max_age);
    let tags = format!(
        "(SELECT lower(t.value) AS tag FROM json_each({item}.tags) t
          UNION ALL SELECT lower(t.value) FROM items p, json_each(p.tags) t WHERE p.id = {item}.parent_id
          UNION ALL SELECT lower(t.value) FROM items p JOIN items g ON g.id = p.parent_id, json_each(g.tags) t WHERE p.id = {item}.parent_id)"
    );
    let list = |tags: &[String]| {
        tags.iter()
            .map(|t| literal(&t.to_lowercase()))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let blocked = match user.blocked_tags.is_empty() {
        true => "1".to_owned(),
        false => format!(
            "NOT EXISTS (SELECT 1 FROM {tags} AS x WHERE x.tag IN ({}))",
            list(&user.blocked_tags)
        ),
    };
    let allowed =
        match &user.allowed_tags {
            None => "1".to_owned(),
            Some(allowed) => {
                format!(
            "((SELECT kind FROM libraries WHERE id = {item}.library_id) IN ('music', 'other')
              OR EXISTS (SELECT 1 FROM {tags} AS x WHERE x.tag IN ({})))",
            if allowed.is_empty() { "NULL".to_owned() } else { list(allowed) }
        )
            }
        };
    format!("({age} AND {blocked} AND {allowed})")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(days: &[u8], from: &str, to: &str) -> Window {
        Window {
            days: days.to_vec(),
            from: from.into(),
            to: to.into(),
        }
    }

    #[test]
    fn hours_on_school_days_and_late_on_saturday() {
        let windows = [
            window(&[1, 2, 3, 4, 5], "16:00", "20:00"),
            window(&[6], "20:00", "01:30"),
        ];
        assert!(allowed_at(&windows, 3, 17 * 60));
        assert!(!allowed_at(&windows, 3, 20 * 60));
        assert!(!allowed_at(&windows, 7, 17 * 60));
        // Saturday night runs into Sunday's small hours, not Saturday's.
        assert!(allowed_at(&windows, 6, 23 * 60));
        assert!(allowed_at(&windows, 7, 60));
        assert!(!allowed_at(&windows, 6, 60));
        assert!(allowed_at(
            &[window(&[1], "00:00", "24:00")],
            1,
            23 * 60 + 59
        ));
        assert_eq!(describe(&windows), "Mon–Fri 16:00–20:00; Sat 20:00–01:30");
        assert_eq!(
            describe(&[window(&[6, 7, 1], "10:00", "12:00")]),
            "Mon, Sat, Sun 10:00–12:00"
        );
    }

    #[test]
    fn schedules_and_tags_are_checked() {
        assert!(check_schedule(&[window(&[1], "16:00", "20:00")]).is_ok());
        for bad in [
            window(&[], "16:00", "20:00"),
            window(&[8], "16:00", "20:00"),
            window(&[1], "4pm", "20:00"),
            window(&[1], "16:00", "16:00"),
            window(&[1], "24:00", "02:00"),
            window(&[1], "25:00", "26:00"),
        ] {
            assert!(
                check_schedule(std::slice::from_ref(&bad)).is_err(),
                "{bad:?}"
            );
        }
        assert_eq!(
            clean_tags(&[" Horror ".into(), "horror".into(), "".into()]).unwrap(),
            ["Horror"]
        );
        assert!(clean_tags(&["a\nb".into()]).is_err());
        assert_eq!(literal("it's"), "'it''s'");
    }
}
