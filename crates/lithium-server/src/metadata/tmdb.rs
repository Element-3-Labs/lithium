//! TMDB (movies). Requires the user's API key: v3 keys as `api_key`, v4 read tokens as bearer.

use anyhow::Result;
use serde::Deserialize;

use super::{Http, Matched};

#[derive(Deserialize, Default)]
struct Search {
    results: Vec<SearchResult>,
}

#[derive(Deserialize)]
struct SearchResult {
    id: i64,
    release_date: Option<String>,
}

#[derive(Deserialize)]
struct Movie {
    id: i64,
    title: String,
    overview: Option<String>,
    release_date: Option<String>,
    #[serde(default)]
    genres: Vec<Genre>,
    poster_path: Option<String>,
    backdrop_path: Option<String>,
    imdb_id: Option<String>,
}

#[derive(Deserialize)]
struct Genre {
    name: String,
}

fn get(http: &Http, key: &str, path: &str, language: &str) -> reqwest::RequestBuilder {
    let request = http
        .client
        .get(format!("{}{path}", http.urls.tmdb_api))
        .query(&[("language", language)]);
    if key.len() > 40 {
        request.bearer_auth(key)
    } else {
        request.query(&[("api_key", key)])
    }
}

fn non_empty(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}

/// TMDB id of the best match: same release year first, then the first result.
pub async fn search_movie(
    http: &Http,
    key: &str,
    language: &str,
    title: &str,
    year: Option<i64>,
) -> Result<Option<String>> {
    let attempts = if year.is_some() {
        vec![year, None]
    } else {
        vec![None]
    };
    for attempt in attempts {
        let mut request = get(http, key, "/search/movie", language).query(&[("query", title)]);
        if let Some(year) = attempt {
            request = request.query(&[("year", year.to_string())]);
        }
        let search: Search = http.json(request).await?.unwrap_or_default();
        let same_year = |r: &&SearchResult| {
            year.is_some_and(|y| {
                r.release_date
                    .as_deref()
                    .is_some_and(|d| d.starts_with(&y.to_string()))
            })
        };
        let best = search
            .results
            .iter()
            .find(same_year)
            .or(search.results.first());
        if let Some(best) = best {
            return Ok(Some(best.id.to_string()));
        }
    }
    Ok(None)
}

/// Movie details; `None` when TMDB does not know the id.
pub async fn movie(http: &Http, key: &str, language: &str, id: &str) -> Result<Option<Matched>> {
    let Ok(id) = id.parse::<i64>() else {
        return Ok(None);
    };
    let movie: Option<Movie> = http
        .json(get(http, key, &format!("/movie/{id}"), language))
        .await?;
    Ok(movie.map(|m| {
        let release = non_empty(m.release_date);
        let mut external_ids =
            std::collections::BTreeMap::from([("tmdb".to_owned(), m.id.to_string())]);
        if let Some(imdb) = non_empty(m.imdb_id) {
            external_ids.insert("imdb".into(), imdb);
        }
        let image =
            |path: Option<String>| non_empty(path).map(|p| format!("{}{p}", http.urls.tmdb_images));
        Matched {
            provider_id: m.id.to_string(),
            title: m.title,
            year: release.as_deref().and_then(|d| d.get(..4)?.parse().ok()),
            overview: non_empty(m.overview),
            air_date: release,
            genres: m.genres.into_iter().map(|g| g.name).collect(),
            external_ids,
            poster_url: image(m.poster_path),
            backdrop_url: image(m.backdrop_path),
        }
    }))
}
