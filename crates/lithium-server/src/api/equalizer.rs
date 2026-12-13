//! The music equalizer, kept in the person's account (it follows them to every device), and the
//! music genres its rules by style can match.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson};
use crate::library::item_visible;

/// The built-in presets' ids (the clients know their curves); `custom` is the person's own curve.
pub const BUILT_IN: [&str; 15] = [
    "flat",
    "rock",
    "pop",
    "dance",
    "electronic",
    "hip-hop",
    "rnb",
    "jazz",
    "classical",
    "acoustic",
    "vocal",
    "bass-boost",
    "treble-boost",
    "loudness",
    "custom",
];
/// Gains, in dB, either way.
const MAX_GAIN: f32 = 12.0;
const MAX_CUSTOM: usize = 30;
const MAX_STYLES: usize = 50;
const MAX_TEXT: usize = 60;

/// A curve of its own, saved under a name.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CustomPreset {
    /// Lowercase letters, digits and dashes, at most 40.
    pub id: String,
    pub name: String,
    /// Gain (dB) of each band: 31, 62, 125, 250, 500 Hz, 1, 2, 4, 8 and 16 kHz.
    pub bands: [f32; 10],
    pub preamp: f32,
}

/// Music of a style (a genre, matched as a word) plays with a preset.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct StyleRule {
    pub genre: String,
    /// A built-in preset's id or a custom one's.
    pub preset: String,
}

/// A person's equalizer.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct Equalizer {
    pub enabled: bool,
    /// The preset for all music: a built-in id, a custom one's, or `custom` (the `bands` below).
    pub preset: String,
    /// The curve of `custom`.
    pub bands: [f32; 10],
    pub preamp: f32,
    #[serde(default)]
    pub custom: Vec<CustomPreset>,
    /// By music style; the first that matches a track wins.
    #[serde(default)]
    pub styles: Vec<StyleRule>,
    /// Songs of a genre with a built-in preset (Rock, Jazz…) play with it, after the person's own
    /// styles and before the preset for all music.
    #[serde(default)]
    pub genre_presets: bool,
    /// Volume leveling (ReplayGain), on whether or not the equalizer is.
    #[serde(default)]
    pub leveling: Leveling,
}

/// How songs are brought to the same loudness ([`crate::loudness`]).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Leveling {
    /// An album's gain while it plays in order (its songs keep their differences), else each song's.
    #[default]
    Auto,
    /// Each song's own gain.
    Track,
    /// The album's gain (a song without an album: its own).
    Album,
    Off,
}

impl Default for Equalizer {
    fn default() -> Self {
        Self {
            enabled: false,
            preset: "flat".into(),
            bands: [0.0; 10],
            preamp: 0.0,
            custom: Vec::new(),
            styles: Vec::new(),
            genre_presets: false,
            leveling: Leveling::Auto,
        }
    }
}

fn bad(message: &str) -> ApiError {
    ApiError::BadRequest(message.into())
}

pub(crate) fn check_gain(gain: f32) -> Result<(), ApiError> {
    if gain.is_finite() && gain.abs() <= MAX_GAIN {
        Ok(())
    } else {
        Err(bad("gains are between -12 and 12 dB"))
    }
}

fn check_text(text: &str, what: &str) -> Result<(), ApiError> {
    let length = text.trim().chars().count();
    if (1..=MAX_TEXT).contains(&length) {
        Ok(())
    } else {
        Err(bad(&format!("{what} has 1 to {MAX_TEXT} characters")))
    }
}

/// Checks everything a client sends: gains, sizes, names, and that presets named exist.
pub fn validate(eq: &Equalizer) -> Result<(), ApiError> {
    eq.bands
        .iter()
        .chain([&eq.preamp])
        .try_for_each(|g| check_gain(*g))?;
    if eq.custom.len() > MAX_CUSTOM {
        return Err(bad("at most 30 presets of your own"));
    }
    if eq.styles.len() > MAX_STYLES {
        return Err(bad("at most 50 styles"));
    }
    for (index, preset) in eq.custom.iter().enumerate() {
        crate::library::validate_icon(&preset.id)
            .map_err(|_| bad("a preset's id is lowercase letters, digits and dashes"))?;
        if BUILT_IN.contains(&preset.id.as_str())
            || eq.custom[..index].iter().any(|p| p.id == preset.id)
        {
            return Err(bad("each preset of your own has an id of its own"));
        }
        check_text(&preset.name, "a preset's name")?;
        preset
            .bands
            .iter()
            .chain([&preset.preamp])
            .try_for_each(|g| check_gain(*g))?;
    }
    let known = |id: &str| BUILT_IN.contains(&id) || eq.custom.iter().any(|p| p.id == id);
    if !known(&eq.preset) {
        return Err(bad("there is no such preset"));
    }
    for rule in &eq.styles {
        check_text(&rule.genre, "a style")?;
        if !known(&rule.preset) {
            return Err(bad("a style's preset doesn't exist"));
        }
    }
    Ok(())
}

/// The signed-in person's equalizer (off until they set it).
#[utoipa::path(get, path = "/me/equalizer", tag = "me", responses((status = 200, body = Equalizer)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Equalizer>, ApiError> {
    let saved: Option<String> = sqlx::query_scalar("SELECT equalizer FROM users WHERE id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(
        saved
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default(),
    ))
}

/// Saves the signed-in person's equalizer.
#[utoipa::path(put, path = "/me/equalizer", tag = "me", request_body = Equalizer,
    responses((status = 200, body = Equalizer), (status = 400, body = crate::error::Problem)))]
pub async fn put(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(mut body): ApiJson<Equalizer>,
) -> Result<Json<Equalizer>, ApiError> {
    for preset in &mut body.custom {
        preset.name = preset.name.trim().to_owned();
    }
    for rule in &mut body.styles {
        rule.genre = rule.genre.trim().to_owned();
    }
    validate(&body)?;
    sqlx::query("UPDATE users SET equalizer = ? WHERE id = ?")
        .bind(serde_json::to_string(&body).map_err(anyhow::Error::from)?)
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    crate::sync::stamp_settings(&state, current.user.id, &["equalizer"]).await?;
    Ok(Json(body))
}

/// A music genre and how many tracks have it.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Genre {
    pub genre: String,
    pub tracks: i64,
}

/// The genres of the music the person may see, most used first (from the files' tags).
#[utoipa::path(get, path = "/music/genres", tag = "items", responses((status = 200, body = Vec<Genre>)))]
pub async fn genres(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Genre>>, ApiError> {
    let visible = item_visible("i", &current);
    Ok(Json(
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT min(g.value) AS genre, count(*) AS tracks
               FROM items i, json_each({genres}) g
              WHERE i.kind = 'track' AND {visible}
              GROUP BY lower(g.value) ORDER BY tracks DESC, genre LIMIT 300",
            genres = crate::api::items::MUSIC_GENRES,
        )))
        .fetch_all(&state.db)
        .await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_equalizer_is_checked_before_it_is_kept() {
        let mut eq = Equalizer {
            enabled: true,
            preset: "rock".into(),
            ..Default::default()
        };
        assert!(validate(&eq).is_ok());
        eq.bands[3] = 12.5;
        assert!(validate(&eq).is_err(), "gain out of range");
        eq.bands[3] = f32::NAN;
        assert!(validate(&eq).is_err(), "not a number");
        eq.bands[3] = -6.0;
        eq.styles.push(StyleRule {
            genre: "Hard Rock".into(),
            preset: "mine".into(),
        });
        assert!(
            validate(&eq).is_err(),
            "a rule names a preset that isn't there"
        );
        eq.custom.push(CustomPreset {
            id: "mine".into(),
            name: "Mine".into(),
            bands: [1.0; 10],
            preamp: -2.0,
        });
        assert!(validate(&eq).is_ok());
        eq.custom.push(CustomPreset {
            id: "mine".into(),
            name: "Again".into(),
            bands: [0.0; 10],
            preamp: 0.0,
        });
        assert!(validate(&eq).is_err(), "two presets with one id");
        eq.custom.pop();
        eq.custom.push(CustomPreset {
            id: "rock".into(),
            name: "Rock 2".into(),
            bands: [0.0; 10],
            preamp: 0.0,
        });
        assert!(validate(&eq).is_err(), "a built-in id");
    }
}
