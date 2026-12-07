//! When backups run: off, daily or weekly at an hour of the server's local time.

use std::time::Duration;

use chrono::{Datelike, NaiveDateTime, NaiveTime, TimeDelta};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[schema(as = BackupEvery)]
#[serde(rename_all = "lowercase")]
pub enum Every {
    Off,
    Daily,
    Weekly,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[schema(as = BackupSchedule)]
pub struct Schedule {
    pub every: Every,
    /// For weekly backups: 0 = Monday … 6 = Sunday.
    pub weekday: u8,
    /// Hour of the day, 0–23, server local time.
    pub hour: u8,
}

impl Default for Schedule {
    fn default() -> Self {
        Self {
            every: Every::Daily,
            weekday: 0,
            hour: 3,
        }
    }
}

impl Schedule {
    pub fn valid(&self) -> bool {
        self.weekday <= 6 && self.hour <= 23
    }

    pub fn interval(&self) -> Option<TimeDelta> {
        match self.every {
            Every::Off => None,
            Every::Daily => Some(TimeDelta::days(1)),
            Every::Weekly => Some(TimeDelta::weeks(1)),
        }
    }

    /// The latest due time at or before `now`.
    pub fn last_due(&self, now: NaiveDateTime) -> Option<NaiveDateTime> {
        let at = NaiveTime::from_hms_opt(self.hour.into(), 0, 0)?;
        let today = now.date().and_time(at);
        match self.every {
            Every::Off => None,
            Every::Daily => Some(if today <= now {
                today
            } else {
                today - TimeDelta::days(1)
            }),
            Every::Weekly => {
                let back =
                    (7 + now.weekday().num_days_from_monday() as i64 - self.weekday as i64) % 7;
                let due = today - TimeDelta::days(back);
                Some(if due <= now {
                    due
                } else {
                    due - TimeDelta::weeks(1)
                })
            }
        }
    }

    /// The next due time after `now`.
    pub fn next_due(&self, now: NaiveDateTime) -> Option<NaiveDateTime> {
        Some(self.last_due(now)? + self.interval()?)
    }

    /// Whether a backup is due: a due time passed since the last attempt (or, with none yet, since
    /// `since`, when the server was created). A time missed while the server was off counts once.
    pub fn due(
        &self,
        last_attempt: Option<NaiveDateTime>,
        since: NaiveDateTime,
        now: NaiveDateTime,
    ) -> bool {
        self.last_due(now)
            .is_some_and(|due| due > last_attempt.unwrap_or(since))
    }
}

/// Every 10 minutes: runs a due backup, and warns when backups stopped working.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let mut ticks = tokio::time::interval(Duration::from_secs(10 * 60));
        loop {
            ticks.tick().await;
            if let Err(e) = tick(&state).await {
                tracing::warn!(error = format!("{e:#}"), "backup schedule");
            }
        }
    });
}

async fn tick(state: &AppState) -> anyhow::Result<()> {
    let settings = super::settings(state).await?;
    let local = |t: chrono::DateTime<chrono::Utc>| t.with_timezone(&chrono::Local).naive_local();
    let last = super::last_run(&state.db)
        .await?
        .and_then(|r| chrono::DateTime::parse_from_rfc3339(&r.at).ok())
        .map(|t| local(t.to_utc()));
    let since = local(super::first_seen(&state.db).await?);
    if settings
        .schedule
        .due(last, since, chrono::Local::now().naive_local())
    {
        super::start(state, super::Reason::Scheduled);
    }
    super::warn_if_stale(state).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    const DAILY: Schedule = Schedule {
        every: Every::Daily,
        weekday: 0,
        hour: 3,
    };

    #[test]
    fn daily_runs_once_per_day() {
        let created = t("2026-01-01 00:00");
        // 2026-12-07 is a Monday.
        assert_eq!(
            DAILY.last_due(t("2026-12-07 02:59")),
            Some(t("2026-12-06 03:00"))
        );
        assert_eq!(
            DAILY.last_due(t("2026-12-07 03:00")),
            Some(t("2026-12-07 03:00"))
        );
        assert!(DAILY.due(Some(t("2026-12-06 03:01")), created, t("2026-12-07 03:05")));
        assert!(!DAILY.due(Some(t("2026-12-07 03:01")), created, t("2026-12-07 09:00")));
        assert_eq!(
            DAILY.next_due(t("2026-12-07 09:00")),
            Some(t("2026-12-08 03:00"))
        );
    }

    #[test]
    fn missed_while_off_runs_once() {
        let created = t("2026-01-01 00:00");
        // Off from Friday to Monday 09:00: one backup now, not three.
        let last = Some(t("2026-12-04 03:01"));
        assert!(DAILY.due(last, created, t("2026-12-07 09:00")));
        assert!(!DAILY.due(Some(t("2026-12-07 09:00")), created, t("2026-12-07 09:10")));
    }

    #[test]
    fn a_new_server_waits_for_the_first_due_time() {
        let created = t("2026-12-07 10:00");
        assert!(!DAILY.due(None, created, t("2026-12-07 12:00")));
        assert!(DAILY.due(None, created, t("2026-12-08 03:00")));
    }

    #[test]
    fn weekly_on_a_weekday() {
        let wednesday = Schedule {
            every: Every::Weekly,
            weekday: 2,
            hour: 23,
        };
        assert_eq!(
            wednesday.last_due(t("2026-12-07 12:00")),
            Some(t("2026-12-02 23:00"))
        );
        assert_eq!(
            wednesday.last_due(t("2026-12-09 23:30")),
            Some(t("2026-12-09 23:00"))
        );
        assert_eq!(
            wednesday.last_due(t("2026-12-09 22:00")),
            Some(t("2026-12-02 23:00"))
        );
        assert_eq!(
            wednesday.next_due(t("2026-12-07 12:00")),
            Some(t("2026-12-09 23:00"))
        );
    }

    #[test]
    fn off_never_runs() {
        let off = Schedule {
            every: Every::Off,
            ..DAILY
        };
        assert!(!off.due(None, t("2020-01-01 00:00"), t("2026-12-07 12:00")));
        assert_eq!(off.next_due(t("2026-12-07 12:00")), None);
    }
}
