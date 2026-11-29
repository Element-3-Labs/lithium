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

#[derive(Deserialize)]
struct Results<T> {
    #[serde(default = "Vec::new")]
    results: Vec<T>,
}

#[derive(Deserialize)]
struct CountryReleases {
    iso_3166_1: String,
    #[serde(default)]
    release_dates: Vec<Release>,
}

#[derive(Deserialize)]
struct Release {
    #[serde(default)]
    certification: String,
}

#[derive(Deserialize)]
struct CountryRating {
    iso_3166_1: String,
    #[serde(default)]
    rating: String,
}

#[derive(Deserialize, Default)]
struct Found {
    #[serde(default)]
    tv_results: Vec<FoundTv>,
}

#[derive(Deserialize)]
struct FoundTv {
    id: i64,
}

/// (country, certification) pairs of a TMDB movie; empty when TMDB has none.
pub async fn movie_ratings(http: &Http, key: &str, id: &str) -> Result<Vec<(String, String)>> {
    let releases: Option<Results<CountryReleases>> = http
        .json(get(
            http,
            key,
            &format!("/movie/{id}/release_dates"),
            "en-US",
        ))
        .await?;
    Ok(releases
        .map_or_else(Vec::new, |r| r.results)
        .into_iter()
        .flat_map(|country| {
            country
                .release_dates
                .into_iter()
                .filter(|r| !r.certification.trim().is_empty())
                .map(move |r| (country.iso_3166_1.clone(), r.certification))
        })
        .collect())
}

/// (country, rating) pairs of a show, found on TMDB by its TVDB or IMDb id.
pub async fn show_ratings(
    http: &Http,
    key: &str,
    tvdb: Option<&str>,
    imdb: Option<&str>,
) -> Result<Vec<(String, String)>> {
    let lookups = [(tvdb, "tvdb_id"), (imdb, "imdb_id")];
    for (id, source) in lookups {
        let Some(id) = id else { continue };
        let found: Found = http
            .json(
                get(http, key, &format!("/find/{id}"), "en-US")
                    .query(&[("external_source", source)]),
            )
            .await?
            .unwrap_or_default();
        if let Some(tv) = found.tv_results.first() {
            let ratings: Option<Results<CountryRating>> = http
                .json(get(
                    http,
                    key,
                    &format!("/tv/{}/content_ratings", tv.id),
                    "en-US",
                ))
                .await?;
            return Ok(ratings
                .map_or_else(Vec::new, |r| r.results)
                .into_iter()
                .filter(|r| !r.rating.trim().is_empty())
                .map(|r| (r.iso_3166_1, r.rating))
                .collect());
        }
    }
    Ok(Vec::new())
}
