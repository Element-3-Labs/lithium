//! OMDb (optional, needs the owner's key): IMDb, Rotten Tomatoes and Metacritic scores.

use anyhow::{Result, bail};
use serde::Deserialize;

use super::Http;
use super::details::Score;

/// OMDb refused the key or the daily limit was reached (HTTP 401).
#[derive(Debug)]
pub struct Refused;

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("OMDb refused the key or the daily limit was reached")
    }
}

impl std::error::Error for Refused {}

#[derive(Deserialize)]
struct Title {
    #[serde(rename = "Response", default)]
    response: String,
    #[serde(rename = "imdbRating")]
    imdb_rating: Option<String>,
    #[serde(rename = "imdbVotes")]
    imdb_votes: Option<String>,
    #[serde(rename = "Ratings", default)]
    ratings: Vec<SourceRating>,
}

#[derive(Deserialize)]
struct SourceRating {
    #[serde(rename = "Source")]
    source: String,
    #[serde(rename = "Value")]
    value: String,
}

/// "8.7" → 8.7; "N/A" → None.
fn number(text: &str) -> Option<f64> {
    text.trim().parse().ok()
}

/// Whether OMDb says `key` isn't one of its keys (it answers 401 for the daily limit too). False when
/// it can't be asked.
pub async fn unknown_key(http: &Http, key: &str) -> bool {
    #[derive(Deserialize)]
    struct Refusal {
        #[serde(rename = "Error", default)]
        error: String,
    }
    let Ok(response) = http
        .client
        .get(format!("{}/", http.urls.omdb_api))
        .query(&[("i", "tt0111161"), ("apikey", key)])
        .send()
        .await
    else {
        return false;
    };
    response.status() == reqwest::StatusCode::UNAUTHORIZED
        && response
            .json::<Refusal>()
            .await
            .is_ok_and(|r| r.error.starts_with("Invalid API key"))
}

/// Scores for an IMDb id; empty when OMDb doesn't know it. `Err(Refused)` on HTTP 401.
pub async fn scores(http: &Http, key: &str, imdb: &str) -> Result<Vec<Score>> {
    http.omdb_limit.wait().await;
    let response = http
        .client
        .get(format!("{}/", http.urls.omdb_api))
        .query(&[("i", imdb), ("apikey", key)])
        .send()
        .await?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err(Refused.into());
    }
    if !response.status().is_success() {
        bail!("OMDb request failed ({})", response.status());
    }
    let title: Title = response.json().await?;
    if title.response != "True" {
        return Ok(Vec::new());
    }
    let mut scores = Vec::new();
    if let Some(value) = title.imdb_rating.as_deref().and_then(number) {
        let votes = title
            .imdb_votes
            .as_deref()
            .and_then(|v| v.replace(',', "").parse().ok());
        scores.push(Score {
            source: "imdb".into(),
            value,
            max: 10.0,
            votes,
        });
    }
    for rating in title.ratings {
        let score = match rating.source.as_str() {
            "Rotten Tomatoes" => rating
                .value
                .strip_suffix('%')
                .and_then(number)
                .map(|v| ("rotten_tomatoes", v)),
            "Metacritic" => rating
                .value
                .split('/')
                .next()
                .and_then(number)
                .map(|v| ("metacritic", v)),
            _ => None,
        };
        if let Some((source, value)) = score {
            scores.push(Score {
                source: source.into(),
                value,
                max: 100.0,
                votes: None,
            });
        }
    }
    Ok(scores)
}
