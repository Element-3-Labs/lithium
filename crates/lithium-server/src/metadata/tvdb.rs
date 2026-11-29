//! TheTVDB v4 (optional, needs the owner's API key and subscriber PIN): show cast and
//! content ratings. TVDB has no audience score.

use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::Deserialize;
use serde_json::json;
use tokio::time::Instant;

use super::Http;
use super::details::{Credit, CreditRole, Details, MAX_ACTORS, PersonIds};

/// Tokens last a month; renew a little earlier.
const TOKEN_LIFETIME: Duration = Duration::from_secs(25 * 24 * 60 * 60);

/// Login state shared across lookups.
#[derive(Default)]
pub struct Tvdb {
    token: tokio::sync::Mutex<Option<(String, Instant)>>,
}

#[derive(Deserialize)]
struct Envelope<T> {
    data: T,
}

#[derive(Deserialize)]
struct Login {
    token: String,
}

#[derive(Deserialize)]
struct Series {
    #[serde(default)]
    characters: Vec<Character>,
    #[serde(default, rename = "contentRatings")]
    content_ratings: Vec<ContentRating>,
    #[serde(rename = "averageRuntime")]
    average_runtime: Option<i64>,
    #[serde(rename = "originalNetwork")]
    original_network: Option<Network>,
}

#[derive(Deserialize)]
struct Character {
    #[serde(default)]
    name: Option<String>,
    #[serde(rename = "peopleId")]
    people_id: Option<i64>,
    #[serde(rename = "personName")]
    person_name: Option<String>,
    #[serde(rename = "personImgURL")]
    person_image: Option<String>,
    #[serde(rename = "peopleType", default)]
    people_type: String,
    #[serde(default)]
    sort: i64,
}

#[derive(Deserialize)]
struct ContentRating {
    name: String,
    country: String,
}

#[derive(Deserialize)]
struct Network {
    name: String,
}

/// TVDB uses ISO 3166 alpha-3 country codes; ratings are picked by alpha-2 region.
fn alpha2(country: &str) -> String {
    let code = match country.to_ascii_lowercase().as_str() {
        "usa" => "US",
        "gbr" => "GB",
        "deu" => "DE",
        "fra" => "FR",
        "can" => "CA",
        "aus" => "AU",
        "esp" => "ES",
        "ita" => "IT",
        "nld" => "NL",
        "che" => "CH",
        "bel" => "BE",
        "bra" => "BR",
        "jpn" => "JP",
        "kor" => "KR",
        other => return other.to_ascii_uppercase(),
    };
    code.into()
}

impl Tvdb {
    async fn token(&self, http: &Http, key: &str, pin: Option<&str>) -> Result<String> {
        let mut token = self.token.lock().await;
        if let Some((value, at)) = token.as_ref()
            && at.elapsed() < TOKEN_LIFETIME
        {
            return Ok(value.clone());
        }
        let mut body = json!({ "apikey": key });
        if let Some(pin) = pin {
            body["pin"] = json!(pin);
        }
        let response = http
            .client
            .post(format!("{}/login", http.urls.tvdb_api))
            .json(&body)
            .send()
            .await?;
        if !response.status().is_success() {
            bail!("TVDB refused the API key or PIN ({})", response.status());
        }
        let login: Envelope<Login> = response
            .json()
            .await
            .context("unexpected TVDB login response")?;
        *token = Some((login.data.token.clone(), Instant::now()));
        Ok(login.data.token)
    }

    async fn series(
        &self,
        http: &Http,
        key: &str,
        pin: Option<&str>,
        id: &str,
    ) -> Result<Option<Series>> {
        for attempt in 0..2 {
            let token = self.token(http, key, pin).await?;
            let response = http
                .client
                .get(format!("{}/series/{id}/extended", http.urls.tvdb_api))
                .bearer_auth(&token)
                .send()
                .await?;
            match response.status() {
                reqwest::StatusCode::NOT_FOUND => return Ok(None),
                // Expired or revoked token: log in again once.
                reqwest::StatusCode::UNAUTHORIZED if attempt == 0 => {
                    *self.token.lock().await = None
                }
                status if !status.is_success() => bail!("TVDB series {id} failed ({status})"),
                _ => {
                    let series: Envelope<Series> = response
                        .json()
                        .await
                        .context("unexpected TVDB series response")?;
                    return Ok(Some(series.data));
                }
            }
        }
        bail!("TVDB refused the session")
    }

    /// Cast, crew and content ratings of a TVDB series.
    pub async fn show_details(
        &self,
        http: &Http,
        key: &str,
        pin: Option<&str>,
        id: &str,
    ) -> Result<Option<Details>> {
        let Some(mut series) = self.series(http, key, pin, id).await? else {
            return Ok(None);
        };
        series.characters.sort_by_key(|c| c.sort);
        let mut actors = 0;
        let credits = series
            .characters
            .into_iter()
            .filter_map(|c| {
                let role = match c.people_type.as_str() {
                    "Actor" => CreditRole::Actor,
                    "Director" => CreditRole::Director,
                    "Writer" => CreditRole::Writer,
                    "Creator" => CreditRole::Creator,
                    _ => return None,
                };
                if role == CreditRole::Actor {
                    actors += 1;
                    if actors > MAX_ACTORS {
                        return None;
                    }
                }
                Some(Credit {
                    name: c.person_name.filter(|n| !n.trim().is_empty())?,
                    role,
                    character: if role == CreditRole::Actor {
                        c.name.unwrap_or_default()
                    } else {
                        String::new()
                    },
                    photo_url: c.person_image.filter(|u| !u.is_empty()),
                    ids: PersonIds {
                        tvdb: c.people_id.map(|id| id.to_string()),
                        ..PersonIds::default()
                    },
                })
            })
            .collect();
        Ok(Some(Details {
            runtime: series.average_runtime.filter(|r| *r > 0),
            studios: series
                .original_network
                .map(|n| n.name)
                .into_iter()
                .collect(),
            credits,
            ratings: series
                .content_ratings
                .into_iter()
                .map(|r| (alpha2(&r.country), r.name))
                .collect(),
            ..Details::default()
        }))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn countries_become_alpha2() {
        assert_eq!(super::alpha2("usa"), "US");
        assert_eq!(super::alpha2("DEU"), "DE");
        assert_eq!(super::alpha2("xyz"), "XYZ");
    }
}
