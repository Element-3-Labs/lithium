//! Which library a title imported from an *arr app goes in: the one whose titles look most like
//! it (their genres and studios), or the one an AI model chooses from the libraries' names and
//! examples.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};
use sqlx::types::Json as DbJson;

use crate::AppState;
use crate::error::ApiError;

/// A library a title can go in, as its titles describe it.
pub struct Library {
    pub id: i64,
    pub name: String,
    /// Its titles of the kind.
    pub size: usize,
    /// How many of its titles have each genre or studio (lowercase).
    pub features: HashMap<String, usize>,
    /// Its latest titles.
    pub examples: Vec<String>,
}

/// The libraries (not streaming ones) a movie, show or artist can go in, with their titles' genres
/// and studios.
pub async fn libraries(state: &AppState, kind: &str) -> Result<Vec<Library>, ApiError> {
    let library_kind = match kind {
        "movie" => "movies",
        "show" => "shows",
        _ => "music",
    };
    type Row = (
        i64,
        String,
        Option<String>,
        Option<DbJson<Vec<String>>>,
        Option<DbJson<Vec<String>>>,
    );
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT l.id, l.name, i.title, i.genres, i.studios FROM libraries l
         LEFT JOIN items i ON i.library_id = l.id AND i.kind = ?
         WHERE l.kind = ? AND l.source != 'indexers' ORDER BY l.id, i.added_at DESC",
    )
    .bind(kind)
    .bind(library_kind)
    .fetch_all(&state.db)
    .await?;
    let mut out: Vec<Library> = Vec::new();
    for (id, name, title, genres, studios) in rows {
        if out.last().is_none_or(|l| l.id != id) {
            out.push(Library {
                id,
                name,
                size: 0,
                features: HashMap::new(),
                examples: Vec::new(),
            });
        }
        let library = out.last_mut().expect("just pushed");
        let Some(title) = title else { continue };
        library.size += 1;
        if library.examples.len() < 8 {
            library.examples.push(title);
        }
        let named: Vec<String> = genres
            .map(|g| g.0)
            .unwrap_or_default()
            .into_iter()
            .chain(studios.map(|s| s.0).unwrap_or_default())
            .collect();
        for feature in features(&named) {
            *library.features.entry(feature).or_default() += 1;
        }
    }
    Ok(out)
}

/// Genres and studios compared without case, each once.
pub fn features(names: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    names
        .iter()
        .map(|n| n.trim().to_lowercase())
        .filter(|n| !n.is_empty() && seen.insert(n.clone()))
        .collect()
}

/// The library whose titles most often share the title's genres and studios, weighed by its size
/// (naive Bayes). Features no library has are left out: they'd favour the smallest ones.
pub fn best(libraries: &[Library], features: &[String]) -> Option<i64> {
    let total: usize = libraries.iter().map(|l| l.size).sum();
    let known: Vec<&String> = features
        .iter()
        .filter(|f| libraries.iter().any(|l| l.features.contains_key(*f)))
        .collect();
    let score = |l: &Library| {
        let size = l.size as f64 + 1.0;
        let prior = (size / (total + libraries.len()) as f64).ln();
        known.iter().fold(prior, |sum, f| {
            sum + ((*l.features.get(*f).unwrap_or(&0) as f64 + 0.5) / size).ln()
        })
    };
    libraries
        .iter()
        .map(|l| (l.id, score(l)))
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(id, _)| id)
}

const PROMPT: &str = "You sort films, TV shows or music artists into the libraries of a home media server. \
Each library has an id, a name, its most common genres and some of its titles: judge from them what it holds \
(for example documentaries, cartoons for children, Japanese anime, concerts, stand-up). For every title given, \
choose the one library it belongs in, and answer with its key and that library's id.";

/// Titles sent to the model at once.
const BATCH: usize = 40;

/// Asks AI model `model_id` which library each title goes in (`titles`: its key and facts). Keys
/// it leaves out, or answers with a library not offered, are left out.
pub async fn ask(
    state: &AppState,
    model_id: i64,
    libraries: &[Library],
    titles: &[(i64, Value)],
) -> Result<HashMap<i64, i64>, ApiError> {
    let model = crate::ai::load(
        &state.db,
        &state.shares.secrets,
        &state.metadata.local_ai,
        model_id,
    )
    .await
    .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?
    .ok_or_else(|| ApiError::BadRequest("no such AI model".into()))?;
    let offered: Vec<Value> = libraries
        .iter()
        .map(|l| {
            let mut common: Vec<(&String, &usize)> = l.features.iter().collect();
            common.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
            json!({
                "id": l.id,
                "name": l.name,
                "common_genres_and_studios": common.iter().take(6).map(|(f, _)| f).collect::<Vec<_>>(),
                "some_titles": l.examples,
            })
        })
        .collect();
    let ids: HashSet<i64> = libraries.iter().map(|l| l.id).collect();
    let schema = json!({
        "type": "object",
        "properties": { "choices": { "type": "array", "items": {
            "type": "object",
            "properties": { "key": { "type": "integer" }, "library_id": { "type": "integer" } },
            "required": ["key", "library_id"],
            "additionalProperties": false,
        } } },
        "required": ["choices"],
        "additionalProperties": false,
    });
    let mut placed = HashMap::new();
    for batch in titles.chunks(BATCH) {
        let keys: HashSet<i64> = batch.iter().map(|(key, _)| *key).collect();
        let facts = json!({
            "libraries": offered,
            "titles": batch.iter().map(|(key, facts)| json!({ "key": key, "title": facts })).collect::<Vec<_>>(),
        });
        let (answer, usage) = crate::ai::ask(
            &state.metadata.http.client,
            &model,
            PROMPT,
            &facts.to_string(),
            &schema,
        )
        .await
        .map_err(|e| ApiError::BadRequest(format!("the AI model gave no answer: {}", e.0)))?;
        crate::ai::record(&state.db, model_id, usage).await?;
        for choice in answer["choices"].as_array().into_iter().flatten() {
            if let (Some(key), Some(library)) =
                (choice["key"].as_i64(), choice["library_id"].as_i64())
                && keys.contains(&key)
                && ids.contains(&library)
            {
                placed.insert(key, library);
            }
        }
    }
    Ok(placed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library(id: i64, size: usize, features: &[(&str, usize)]) -> Library {
        Library {
            id,
            name: String::new(),
            size,
            features: features
                .iter()
                .map(|(f, n)| ((*f).to_owned(), *n))
                .collect(),
            examples: vec![],
        }
    }

    #[test]
    fn titles_go_where_their_genres_and_studios_are_common() {
        let libraries = [
            library(
                1,
                1200,
                &[
                    ("drama", 440),
                    ("action", 410),
                    ("animation", 20),
                    ("family", 54),
                    ("adventure", 277),
                ],
            ),
            library(
                2,
                216,
                &[
                    ("animation", 200),
                    ("family", 197),
                    ("adventure", 124),
                    ("action", 18),
                ],
            ),
            library(3, 186, &[("documentary", 180), ("history", 28)]),
            library(4, 2, &[("animation", 2), ("action", 1), ("ufotable", 1)]),
        ];
        let f =
            |names: &[&str]| features(&names.iter().map(|n| (*n).to_owned()).collect::<Vec<_>>());
        assert_eq!(
            best(&libraries, &f(&["Animation", "Family", "Adventure"])),
            Some(2)
        );
        assert_eq!(best(&libraries, &f(&["Drama", "Action"])), Some(1));
        assert_eq!(best(&libraries, &f(&["Documentary"])), Some(3));
        assert_eq!(
            best(&libraries, &f(&["Animation", "Action", "ufotable"])),
            Some(4)
        );
        // Nothing known: the biggest library; an unknown studio changes nothing.
        assert_eq!(best(&libraries, &f(&[])), Some(1));
        assert_eq!(best(&libraries, &f(&["Drama", "Some Studio"])), Some(1));
        assert_eq!(best(&[], &f(&["Drama"])), None);
    }
}
