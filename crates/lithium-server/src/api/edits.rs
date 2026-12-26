//! Metadata edited by hand: an admin sets a title's fields, each one edited is locked so
//! refreshes leave it alone, and unlocking one gives it back to the providers.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Deserializer};
use utoipa::ToSchema;

use super::AppState;
use super::items::{Item, visible_item};
use crate::auth::Admin;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{ItemKind, parse};
use crate::metadata::{self, RefreshMode, RefreshScope};

/// Fields an admin can lock by editing them.
pub(crate) const LOCKABLE: [&str; 8] = [
    "title",
    "sort_title",
    "year",
    "air_date",
    "overview",
    "tagline",
    "genres",
    "studios",
];
pub(crate) const MAX_TEXT: usize = 500;
pub(crate) const MAX_OVERVIEW: usize = 10_000;
const MAX_LIST: usize = 50;
const MAX_WORD: usize = 100;

/// SQL for column `field` set to `value` by a refresh, unless an admin locked it.
pub(crate) fn unless_locked(field: &str, value: &str) -> String {
    format!("CASE WHEN instr(locked, '\"{field}\"') > 0 THEN {field} ELSE {value} END")
}

/// What an admin changes; a field left out stays as it is. Each field given is locked.
#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct MetadataEdit {
    pub title: Option<String>,
    /// How it sorts; made from the title when the title changes and this is left out.
    pub sort_title: Option<String>,
    /// Null clears it.
    #[serde(default, deserialize_with = "given")]
    #[schema(value_type = Option<i64>, nullable)]
    pub year: Option<Option<i64>>,
    /// Release or air date, `YYYY-MM-DD`; null clears it.
    #[serde(default, deserialize_with = "given")]
    #[schema(value_type = Option<String>, nullable)]
    pub air_date: Option<Option<String>>,
    /// Empty clears it.
    pub overview: Option<String>,
    /// Empty clears it.
    pub tagline: Option<String>,
    pub genres: Option<Vec<String>>,
    /// Studios (movies) or networks (shows).
    pub studios: Option<Vec<String>>,
    /// Labels; never locked (no provider sets them).
    pub tags: Option<Vec<String>>,
    /// Fields to give back to the providers: unlocked, and the title is refreshed.
    #[serde(default)]
    pub unlock: Vec<String>,
}

/// A present JSON value, null included: `Some(None)` for null, as `Option<Option<_>>`.
fn given<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<Option<T>>, D::Error> {
    Option::<T>::deserialize(d).map(Some)
}

pub(crate) fn text(
    name: &str,
    value: &str,
    max: usize,
    required: bool,
) -> Result<String, ApiError> {
    let value = value.trim();
    if (required && value.is_empty()) || value.chars().count() > max {
        let least = if required { 1 } else { 0 };
        return Err(ApiError::BadRequest(format!(
            "{name} must be {least} to {max} characters"
        )));
    }
    Ok(value.to_owned())
}

/// Trimmed, without blanks or repeats (letter case ignored), in the order given.
pub(crate) fn words(name: &str, list: &[String]) -> Result<Vec<String>, ApiError> {
    let mut out: Vec<String> = Vec::new();
    for word in list.iter().map(|w| w.trim()).filter(|w| !w.is_empty()) {
        if word.chars().count() > MAX_WORD {
            return Err(ApiError::BadRequest(format!(
                "{name}: each at most {MAX_WORD} characters"
            )));
        }
        if !out.iter().any(|w| w.eq_ignore_ascii_case(word)) {
            out.push(word.to_owned());
        }
    }
    if out.len() > MAX_LIST {
        return Err(ApiError::BadRequest(format!("{name}: at most {MAX_LIST}")));
    }
    Ok(out)
}

/// Edits a title's metadata by hand (admins). Each field given is locked: refreshes keep it.
#[utoipa::path(
    operation_id = "edit_item_metadata",
    patch,
    path = "/items/{id}/metadata",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    request_body = MetadataEdit,
    responses(
        (status = 200, body = Item),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn edit(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<MetadataEdit>,
) -> Result<Json<Item>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    if matches!(item.kind, ItemKind::Station | ItemKind::Mix) {
        return Err(ApiError::BadRequest(
            "stations and radios are edited from their library".into(),
        ));
    }
    if let Some(bad) = body.unlock.iter().find(|f| !LOCKABLE.contains(&f.as_str())) {
        return Err(ApiError::BadRequest(format!(
            "unlock: unknown field {bad:?}"
        )));
    }

    // (column, value) for each field given; null clears it.
    let mut set: Vec<(&str, Option<String>)> = Vec::new();
    if let Some(title) = &body.title {
        let title = text("title", title, MAX_TEXT, true)?;
        if body.sort_title.is_none() {
            set.push(("sort_title", Some(parse::sort_title(&title))));
        }
        set.push(("title", Some(title)));
    }
    if let Some(sort) = &body.sort_title {
        set.push((
            "sort_title",
            Some(text("sort_title", sort, MAX_TEXT, true)?),
        ));
    }
    if let Some(year) = body.year {
        if year.is_some_and(|y| !(1800..=2200).contains(&y)) {
            return Err(ApiError::BadRequest("year must be 1800 to 2200".into()));
        }
        set.push(("year", year.map(|y| y.to_string())));
    }
    if let Some(date) = &body.air_date {
        let date = date.as_deref().map(str::trim).filter(|d| !d.is_empty());
        if date.is_some_and(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_err()) {
            return Err(ApiError::BadRequest("air_date must be YYYY-MM-DD".into()));
        }
        set.push(("air_date", date.map(str::to_owned)));
    }
    if let Some(overview) = &body.overview {
        let overview = text("overview", overview, MAX_OVERVIEW, false)?;
        set.push(("overview", Some(overview).filter(|o| !o.is_empty())));
    }
    if let Some(tagline) = &body.tagline {
        let tagline = text("tagline", tagline, MAX_TEXT, false)?;
        set.push(("tagline", Some(tagline).filter(|t| !t.is_empty())));
    }
    if let Some(genres) = &body.genres {
        set.push((
            "genres",
            Some(serde_json::json!(words("genres", genres)?).to_string()),
        ));
    }
    if let Some(studios) = &body.studios {
        set.push((
            "studios",
            Some(serde_json::json!(words("studios", studios)?).to_string()),
        ));
    }
    let tags = body.tags.as_deref().map(|t| words("tags", t)).transpose()?;

    let mut locked: Vec<String> =
        sqlx::query_scalar::<_, String>("SELECT locked FROM items WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await
            .map(|l| serde_json::from_str(&l).unwrap_or_default())?;
    locked.retain(|f| !body.unlock.contains(f));
    for (field, _) in &set {
        // A sort title made from an edited title follows the title's lock.
        let derived = *field == "sort_title" && body.sort_title.is_none();
        if !derived && !locked.iter().any(|f| f == field) {
            locked.push((*field).to_owned());
        }
    }

    let mut tx = crate::db::begin_write(&state.db).await?;
    for (field, value) in &set {
        // `field` is one of LOCKABLE's names, never the caller's text.
        let value_sql = if *field == "year" {
            "CAST(? AS INTEGER)"
        } else {
            "?"
        };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET {field} = {value_sql} WHERE id = ?"
        )))
        .bind(value)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    if let Some(tags) = &tags {
        sqlx::query("UPDATE items SET tags = ? WHERE id = ?")
            .bind(serde_json::json!(tags).to_string())
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("UPDATE items SET locked = ? WHERE id = ?")
        .bind(serde_json::json!(locked).to_string())
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    if !body.unlock.is_empty() {
        // What was unlocked comes back from the providers.
        metadata::queue_refresh(&state.db, RefreshScope::Item(id), RefreshMode::Replace).await?;
    } else if !set.is_empty() {
        // A library that writes NFOs gets the edit in its NFO.
        sqlx::query(
            "UPDATE items SET artwork_pending = CASE WHEN artwork_pending = 1 THEN 1 ELSE 2 END
             WHERE id = ? AND (SELECT write_nfo FROM libraries WHERE id = items.library_id)",
        )
        .bind(id)
        .execute(&state.db)
        .await?;
        // So does the NFO of a title described by hand when it was imported. The edit is saved
        // here in any case: a disk that can't be written now doesn't undo it.
        if let Err(e) = state.metadata.sync_added_nfo(id).await {
            tracing::warn!(
                item = id,
                error = format!("{e:#}"),
                "edit not saved in the NFO"
            );
        }
    }
    state.metadata.request();
    Ok(Json(visible_item(&state, &current, id).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_trimmed_without_blanks_or_repeats() {
        let list = ["  Drama ", "", "drama", "Sci-Fi"].map(String::from);
        assert_eq!(words("genres", &list).unwrap(), ["Drama", "Sci-Fi"]);
        assert!(words("tags", &["x".repeat(101)]).is_err());
        assert!(words("tags", &(0..51).map(|n| n.to_string()).collect::<Vec<_>>()).is_err());
    }

    #[test]
    fn a_refresh_keeps_locked_fields() {
        assert_eq!(
            unless_locked("title", "?1"),
            "CASE WHEN instr(locked, '\"title\"') > 0 THEN title ELSE ?1 END"
        );
    }
}
