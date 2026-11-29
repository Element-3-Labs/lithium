//! Calendars (admins): what's coming for wanted titles, and upcoming releases to discover.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::acquire::monitor::{self, Status, TargetStatus, WANTED_COLUMNS, WANTED_FROM, Wanted};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};

/// The longest range of my calendar, in days.
const MINE_MAX_DAYS: i64 = 62;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct Range {
    /// First day, `YYYY-MM-DD`.
    pub from: String,
    /// Last day, included.
    pub to: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum CalendarStatus {
    /// Not out yet.
    Upcoming,
    Available,
    Downloading,
    Missing,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct CalendarEntry {
    pub date: String,
    /// `episode` or `movie`.
    pub kind: String,
    /// `air` for episodes; `cinema`, `digital` or `physical` for movies.
    pub release: String,
    pub wanted_id: i64,
    pub title: String,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub episode_title: Option<String>,
    pub poster_url: Option<String>,
    pub status: CalendarStatus,
}

/// Checks a range and returns its length in days.
pub(crate) async fn days(state: &AppState, range: &Range, max: i64) -> Result<i64, ApiError> {
    let valid = |d: &str| d.len() == 10 && d.chars().all(|c| c.is_ascii_digit() || c == '-');
    if !valid(&range.from) || !valid(&range.to) {
        return Err(ApiError::BadRequest("dates are YYYY-MM-DD".into()));
    }
    let span: Option<f64> = sqlx::query_scalar("SELECT julianday(?2) - julianday(?1)")
        .bind(&range.from)
        .bind(&range.to)
        .fetch_one(&state.db)
        .await?;
    match span {
        Some(span) if (0.0..max as f64).contains(&span) => Ok(span as i64 + 1),
        Some(_) => Err(ApiError::BadRequest(format!(
            "the range must run forward, over at most {max} days"
        ))),
        None => Err(ApiError::BadRequest("dates are YYYY-MM-DD".into())),
    }
}

fn status(target: Option<&TargetStatus>, date: &str, today: &str) -> CalendarStatus {
    if date > today {
        return CalendarStatus::Upcoming;
    }
    match target.map(|t| t.status) {
        Some(Status::Available | Status::Upgradable) => CalendarStatus::Available,
        Some(Status::Downloading) => CalendarStatus::Downloading,
        _ => CalendarStatus::Missing,
    }
}

/// Wanted episodes' air dates and wanted movies' releases between two days, with their status.
#[utoipa::path(operation_id = "my_calendar", get, path = "/calendar", tag = "monitoring", params(Range),
    responses((status = 200, body = Vec<CalendarEntry>), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn mine(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(range): ApiQuery<Range>,
) -> Result<Json<Vec<CalendarEntry>>, ApiError> {
    current.require_admin()?;
    days(&state, &range, MINE_MAX_DAYS).await?;
    let today: String = sqlx::query_scalar("SELECT date('now')")
        .fetch_one(&state.db)
        .await?;
    let entries: Vec<Wanted> = sqlx::query_as(&format!(
        "SELECT {WANTED_COLUMNS} FROM {WANTED_FROM}
         WHERE EXISTS (SELECT 1 FROM wanted_episodes e WHERE e.wanted_id = w.id AND e.monitored AND e.air_date BETWEEN ?1 AND ?2)
            OR w.cinema_date BETWEEN ?1 AND ?2 OR w.digital_date BETWEEN ?1 AND ?2 OR w.physical_date BETWEEN ?1 AND ?2"
    ))
    .bind(&range.from)
    .bind(&range.to)
    .fetch_all(&state.db)
    .await?;
    let mut out = Vec::new();
    for wanted in entries {
        let targets = monitor::targets(&state.db, &wanted).await?;
        let entry = |date: &str, release: &str, target: Option<&TargetStatus>| CalendarEntry {
            date: date.to_owned(),
            kind: if wanted.kind == "movie" {
                "movie"
            } else {
                "episode"
            }
            .into(),
            release: release.into(),
            wanted_id: wanted.id,
            title: wanted.title.clone(),
            season: target.and_then(|t| t.season),
            episode: target.and_then(|t| t.episode),
            episode_title: target
                .filter(|_| wanted.kind == "show")
                .and_then(|t| t.title.clone()),
            poster_url: wanted.poster_url.clone(),
            status: status(target, date, &today),
        };
        if wanted.kind == "movie" {
            let dates = [
                ("cinema", &wanted.cinema_date),
                ("digital", &wanted.digital_date),
                ("physical", &wanted.physical_date),
            ];
            for (release, date) in dates {
                if let Some(date) = date
                    .as_deref()
                    .filter(|d| (range.from.as_str()..=range.to.as_str()).contains(d))
                {
                    out.push(entry(date, release, targets.first()));
                }
            }
        } else {
            let by_episode: HashMap<(i64, i64), &TargetStatus> = targets
                .iter()
                .filter_map(|t| Some(((t.season?, t.episode?), t)))
                .collect();
            for target in by_episode.values() {
                if let Some(date) = target.air_date.as_deref().filter(|d| {
                    target.monitored && (range.from.as_str()..=range.to.as_str()).contains(d)
                }) {
                    out.push(entry(date, "air", Some(target)));
                }
            }
        }
    }
    out.sort_by(|a, b| {
        (&a.date, &a.title, a.season, a.episode).cmp(&(&b.date, &b.title, b.season, b.episode))
    });
    Ok(Json(out))
}
