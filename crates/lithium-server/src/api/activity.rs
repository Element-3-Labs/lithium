//! The Jobs page: what the server does in the background, and the controls admins have on it.

use axum::Json;
use axum::extract::State;

use crate::AppState;
use crate::auth::Admin;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::jobs::{Control, JobList, JobSwitch, SWITCHES};
use crate::metadata::{JOB_CHECKING, JOB_DETAILS, JOB_MATCHING};

/// Every background job running or waiting, and the runs of the last day (admins).
#[utoipa::path(get, path = "/activity", operation_id = "list_jobs", tag = "server",
    responses((status = 200, body = JobList), (status = 403, body = crate::error::Problem)))]
pub async fn list(State(state): State<AppState>, _: Admin) -> Result<Json<JobList>, ApiError> {
    listed(&state).await
}

/// The jobs, and what plays now.
pub(super) async fn listed(state: &AppState) -> Result<Json<JobList>, ApiError> {
    let mut list = state.jobs.list();
    list.playing = crate::analysis::playing_now(state).await?;
    Ok(Json(list))
}

/// The control a job is asked for, when it runs and takes it: 404 when it doesn't run, 400 when
/// it doesn't take that control.
fn check(state: &AppState, job: &str, control: Control) -> Result<(), ApiError> {
    let listed = state.jobs.list();
    let found = listed
        .jobs
        .iter()
        .find(|j| j.id == job)
        .ok_or(ApiError::NotFound)?;
    if !found.controls.contains(&control) {
        return Err(ApiError::BadRequest(format!(
            "{} can't be {}",
            found.name,
            if control == Control::Cancel {
                "cancelled"
            } else {
                "paused"
            }
        )));
    }
    Ok(())
}

/// Cancels a job: what it queued goes back as it was, the item under way finishes (admins).
#[utoipa::path(post, path = "/activity/{job}/cancel", operation_id = "cancel_job", tag = "server",
    params(("job" = String, Path, description = "Job id")),
    responses((status = 200, body = JobList), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn cancel(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(job): ApiPath<String>,
) -> Result<Json<JobList>, ApiError> {
    cancelled(&state, &job).await
}

pub(super) async fn cancelled(state: &AppState, job: &str) -> Result<Json<JobList>, ApiError> {
    check(state, job, Control::Cancel)?;
    // The queue goes back as it was before the run: never matched titles unmatched, matched
    // ones as they were; details aren't fetched (a later "Fill in missing info" asks again).
    let undo = match job {
        JOB_MATCHING => Some(
            "UPDATE items SET metadata_status = CASE WHEN provider_id IS NULL THEN 'unmatched' ELSE 'matched' END
             WHERE metadata_status = 'pending' AND match_check = 0 AND kind IN ('movie', 'show', 'artist', 'album')",
        ),
        JOB_CHECKING => Some("UPDATE items SET metadata_status = 'matched', match_check = 0 WHERE metadata_status = 'pending' AND match_check = 1"),
        JOB_DETAILS => Some("UPDATE items SET details_status = 'done' WHERE details_status = 'pending'"),
        _ => None,
    };
    if let Some(sql) = undo {
        sqlx::query(sql).execute(&state.db).await?;
    }
    state.jobs.cancel(job);
    listed(state).await
}

/// Pauses a job before its next item (admins).
#[utoipa::path(post, path = "/activity/{job}/pause", operation_id = "pause_job", tag = "server",
    params(("job" = String, Path, description = "Job id")),
    responses((status = 200, body = JobList), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn pause(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(job): ApiPath<String>,
) -> Result<Json<JobList>, ApiError> {
    paused(&state, &job, true).await
}

pub(super) async fn paused(
    state: &AppState,
    job: &str,
    paused: bool,
) -> Result<Json<JobList>, ApiError> {
    check(state, job, Control::Pause)?;
    state.jobs.pause(job, paused);
    listed(state).await
}

/// Resumes a paused job (admins).
#[utoipa::path(post, path = "/activity/{job}/resume", operation_id = "resume_job", tag = "server",
    params(("job" = String, Path, description = "Job id")),
    responses((status = 200, body = JobList), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn resume(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(job): ApiPath<String>,
) -> Result<Json<JobList>, ApiError> {
    paused(&state, &job, false).await
}

/// The jobs that can be turned off, and whether each is on (admins).
#[utoipa::path(get, path = "/settings/jobs", operation_id = "get_job_switches", tag = "settings",
    responses((status = 200, body = [JobSwitch]), (status = 403, body = crate::error::Problem)))]
pub async fn switches(State(state): State<AppState>, _: Admin) -> Json<Vec<JobSwitch>> {
    Json(state.jobs.switches())
}

/// Turns a job on or off for good (admins): off, it stops at once and keeps what it made; on, it
/// goes on from there.
#[utoipa::path(put, path = "/settings/jobs", operation_id = "set_job_switch", tag = "settings",
    request_body = JobSwitch,
    responses((status = 200, body = [JobSwitch]), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn set_switch(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<JobSwitch>,
) -> Result<Json<Vec<JobSwitch>>, ApiError> {
    turned(&state, &body).await
}

pub(super) async fn turned(
    state: &AppState,
    job: &JobSwitch,
) -> Result<Json<Vec<JobSwitch>>, ApiError> {
    if !SWITCHES.contains(&job.id.as_str()) {
        return Err(ApiError::BadRequest("this job can't be turned off".into()));
    }
    state.jobs.switch(&state.db, job).await?;
    Ok(Json(state.jobs.switches()))
}
