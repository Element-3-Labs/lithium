//! The usage count: at most once a UTC day, an anonymous count of this server and of the devices
//! that used it, sent to lithium.stream, which stores it in PostHog without the IP address. It
//! carries no identifier of any kind: no id, name or address, no count of titles, users or
//! libraries. On unless an admin turns it off, or `LITHIUM_USAGE=off`.

use std::time::Duration;

use anyhow::Result;
use chrono::{DateTime, Datelike, NaiveDate, TimeDelta, Utc};
use serde_json::{Map, Value};
use sqlx::SqlitePool;

use crate::AppState;
use crate::metadata::{set_setting, setting};

const URL: &str = "https://lithium.stream/api/usage";
/// The `settings` key of the switch: `off` once turned off (absent: on).
pub const SETTING_OFF: &str = "usage_off";
/// The `settings` key of the UTC day of the last successful send (`YYYY-MM-DD`).
pub const SETTING_LAST: &str = "usage_last_sent";
const KINDS: [&str; 6] = ["tv", "desktop", "phone", "tablet", "browser", "other"];

/// A device's kind, from its session's name: the apps name their sessions ("Android TV",
/// "iPhone", "Desktop app", "Web browser"…, `deviceName()` in the web UI), else the User-Agent does
/// ("Chrome on macOS"). A name changed by hand counts by what it still says, else as `other`.
pub fn kind(name: &str) -> &'static str {
    let name = name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| name.contains(w));
    if has(&[
        "web browser",
        "chrome",
        "firefox",
        "safari",
        "edge",
        "opera",
    ]) {
        "browser"
    } else if has(&["tv", "xbox"]) {
        "tv"
    } else if has(&["ipad", "tablet"]) {
        "tablet"
    } else if has(&["iphone", "phone", "android", "lithium app"]) {
        "phone"
    } else if has(&["desktop"]) {
        "desktop"
    } else {
        "other"
    }
}

/// Whether the admin left the count on (`LITHIUM_USAGE=off` is checked when sending).
pub async fn enabled(db: &SqlitePool) -> Result<bool> {
    Ok(setting(db, SETTING_OFF).await?.is_none())
}

pub async fn set_enabled(db: &SqlitePool, on: bool) -> Result<()> {
    set_setting(db, SETTING_OFF, (!on).then_some("off")).await
}

fn env_off() -> bool {
    std::env::var("LITHIUM_USAGE").is_ok_and(|v| v.eq_ignore_ascii_case("off"))
}

/// The UTC day of the last successful send.
pub async fn last_sent(db: &SqlitePool) -> Result<Option<NaiveDate>> {
    Ok(setting(db, SETTING_LAST)
        .await?
        .and_then(|day| day.parse().ok()))
}

/// `{prefix}_{kind}` and `{prefix}_total`: device sessions used since `since`.
async fn devices(
    db: &SqlitePool,
    since: DateTime<Utc>,
    prefix: &str,
    out: &mut Map<String, Value>,
) -> Result<()> {
    // shortcut: each profile used on one device is its own session and counts as a device; a device id per session would count it once.
    let names: Vec<String> =
        sqlx::query_scalar("SELECT name FROM sessions WHERE kind = 'device' AND last_used_at >= ?")
            .bind(since.format("%Y-%m-%dT%H:%M:%SZ").to_string())
            .fetch_all(db)
            .await?;
    for k in KINDS {
        let n = names.iter().filter(|name| kind(name) == k).count();
        out.insert(format!("{prefix}_{k}"), n.into());
    }
    out.insert(format!("{prefix}_total"), names.len().into());
    Ok(())
}

/// What a send at `now` contains.
pub async fn payload(state: &AppState, now: DateTime<Utc>) -> Result<Value> {
    let today = now.date_naive();
    // Sends only move forward: a last send in another week or month makes this one its first.
    let last = last_sent(&state.db).await?;
    let first_week = last.is_none_or(|d| d.iso_week() != today.iso_week());
    let first_month = last.is_none_or(|d| (d.year(), d.month()) != (today.year(), today.month()));
    let os = match std::env::consts::OS {
        os @ ("macos" | "linux" | "windows") => os,
        _ => "other",
    };
    let mut out = Map::new();
    out.insert("version".into(), crate::VERSION.into());
    out.insert("os".into(), os.into());
    out.insert(
        "install".into(),
        crate::api::server_update::how(state).into(),
    );
    out.insert("first_this_week".into(), first_week.into());
    out.insert("first_this_month".into(), first_month.into());
    devices(&state.db, now - TimeDelta::hours(24), "apps", &mut out).await?;
    if first_month {
        devices(&state.db, now - TimeDelta::days(30), "apps_month", &mut out).await?;
    }
    Ok(Value::Object(out))
}

/// Sends the count to `url` when it's on and none was sent today. True: sent now.
pub async fn tick(state: &AppState, url: &str, now: DateTime<Utc>) -> Result<bool> {
    let today = now.date_naive();
    if env_off()
        || !enabled(&state.db).await?
        || last_sent(&state.db).await?.is_some_and(|d| d >= today)
    {
        return Ok(false);
    }
    let body = payload(state, now).await?;
    crate::connections::client()
        .post(url)
        .json(&body)
        .send()
        .await?
        .error_for_status()?;
    set_setting(&state.db, SETTING_LAST, Some(&today.to_string())).await?;
    Ok(true)
}

/// Checks 10 minutes after start, then hourly; a failure is retried the next hour.
/// `LITHIUM_USAGE_URL` changes the endpoint, `LITHIUM_USAGE_DELAY` (seconds) both waits (tests).
pub fn spawn(state: AppState) {
    let url = std::env::var("LITHIUM_USAGE_URL").unwrap_or_else(|_| URL.into());
    let delay = std::env::var("LITHIUM_USAGE_DELAY")
        .ok()
        .and_then(|s| s.parse().ok())
        .map(Duration::from_secs);
    tokio::spawn(async move {
        tokio::time::sleep(delay.unwrap_or(Duration::from_secs(10 * 60))).await;
        loop {
            match tick(&state, &url, Utc::now()).await {
                Ok(true) => tracing::debug!("usage count sent"),
                Ok(false) => {}
                Err(e) => tracing::debug!(error = format!("{e:#}"), "usage count not sent"),
            }
            tokio::time::sleep(delay.unwrap_or(Duration::from_secs(60 * 60))).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::kind;

    #[test]
    fn devices_count_by_the_name_their_app_gives() {
        for (name, expected) in [
            ("Android TV", "tv"),
            ("Samsung TV", "tv"),
            ("LG TV", "tv"),
            ("Apple TV", "tv"),
            ("Xbox", "tv"),
            ("Lithium app on tvOS", "tv"),
            ("iPhone", "phone"),
            ("Android phone", "phone"),
            ("Lithium app on Android", "phone"),
            ("iPad", "tablet"),
            ("Android tablet", "tablet"),
            ("Desktop app", "desktop"),
            ("Lithium desktop", "desktop"),
            ("Web browser", "browser"),
            ("Chrome on macOS", "browser"),
            ("Firefox on Android", "browser"),
            ("curl", "other"),
            ("Grandma's", "other"),
        ] {
            assert_eq!(kind(name), expected, "{name}");
        }
    }
}
