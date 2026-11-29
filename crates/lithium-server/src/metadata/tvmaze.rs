//! TVmaze (shows, seasons, episodes). No key needed; at most 2 requests per second.

use std::collections::{BTreeMap, HashMap};

use anyhow::Result;
use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::details::{Credit, CreditRole, Details, MAX_ACTORS, PersonIds, Score};
use super::{Http, Matched, strip_html};

#[derive(Deserialize)]
struct SearchHit {
    show: ShowRef,
}

#[derive(Deserialize)]
struct FullHit {
    show: Show,
}

#[derive(Deserialize)]
struct ShowRef {
    id: i64,
    premiered: Option<String>,
}

#[derive(Deserialize)]
struct Show {
    id: i64,
    name: String,
    premiered: Option<String>,
    summary: Option<String>,
    #[serde(default)]
    genres: Vec<String>,
    image: Option<Image>,
    #[serde(default)]
    externals: Externals,
}

#[derive(Deserialize, Default)]
struct Externals {
    thetvdb: Option<i64>,
    imdb: Option<String>,
}

#[derive(Deserialize)]
struct Image {
    original: Option<String>,
}

#[derive(Deserialize)]
struct Season {
    number: i64,
    summary: Option<String>,
    #[serde(rename = "premiereDate")]
    premiere_date: Option<String>,
    image: Option<Image>,
}

#[derive(Deserialize)]
struct Episode {
    id: i64,
    name: Option<String>,
    season: i64,
    number: Option<i64>,
    airdate: Option<String>,
    summary: Option<String>,
    image: Option<Image>,
}

/// A show with its seasons (by number) and episodes (by season and number; specials are season 0).
#[derive(Debug, Clone)]
pub struct ShowMatch {
    pub show: Matched,
    pub seasons: HashMap<i64, Matched>,
    pub episodes: HashMap<(i64, i64), Matched>,
}

async fn get<T: DeserializeOwned>(
    http: &Http,
    path: &str,
    query: &[(&str, &str)],
) -> Result<Option<T>> {
    http.tvmaze_limit.wait().await;
    http.json(
        http.client
            .get(format!("{}{path}", http.urls.tvmaze_api))
            .query(query),
    )
    .await
}

fn year_of(date: &Option<String>) -> Option<i64> {
    date.as_deref().and_then(|d| d.get(..4)?.parse().ok())
}

fn text(html: Option<String>) -> Option<String> {
    html.map(|h| strip_html(&h)).filter(|t| !t.is_empty())
}

fn image(image: Option<Image>) -> Option<String> {
    image.and_then(|i| i.original)
}

/// TVmaze id of the best match: same premiere year first (when known), then the best score.
pub async fn search_show(http: &Http, query: &str, year: Option<i64>) -> Result<Option<String>> {
    let hits: Vec<SearchHit> = get(http, "/search/shows", &[("q", query)])
        .await?
        .unwrap_or_default();
    let same_year = |h: &&SearchHit| year.is_some() && year_of(&h.show.premiered) == year;
    let best = hits.iter().find(same_year).or(hits.first());
    Ok(best.map(|h| h.show.id.to_string()))
}

/// An episode airing, for the discover calendar.
#[derive(Debug, Clone)]
pub struct Airing {
    pub show_id: String,
    pub show: String,
    pub season: i64,
    pub episode: Option<i64>,
    pub episode_title: Option<String>,
    pub date: String,
    pub genres: Vec<String>,
    /// TV network or streaming service.
    pub network: Option<String>,
    pub poster_url: Option<String>,
    pub overview: Option<String>,
    /// The show's first air date.
    pub premiered: Option<String>,
    /// TVmaze's popularity, 0 to 100.
    pub weight: i64,
}

#[derive(Deserialize)]
struct ScheduledEpisode {
    season: i64,
    number: Option<i64>,
    name: Option<String>,
    airdate: Option<String>,
    show: Option<ScheduledShow>,
    #[serde(rename = "_embedded")]
    embedded: Option<EmbeddedShow>,
}

#[derive(Deserialize)]
struct EmbeddedShow {
    show: ScheduledShow,
}

#[derive(Deserialize)]
struct ScheduledShow {
    id: i64,
    name: String,
    premiered: Option<String>,
    summary: Option<String>,
    #[serde(default)]
    genres: Vec<String>,
    image: Option<Image>,
    network: Option<Channel>,
    #[serde(rename = "webChannel")]
    web_channel: Option<Channel>,
    weight: Option<i64>,
}

#[derive(Deserialize)]
struct Channel {
    name: String,
}

/// Episodes airing on `date` (YYYY-MM-DD): on TV in `country`, and on streaming services.
pub async fn schedule(http: &Http, date: &str, country: &str) -> Result<Vec<Airing>> {
    let tv: Vec<ScheduledEpisode> = get(http, "/schedule", &[("country", country), ("date", date)])
        .await?
        .unwrap_or_default();
    let web: Vec<ScheduledEpisode> = get(http, "/schedule/web", &[("date", date)])
        .await?
        .unwrap_or_default();
    Ok(tv
        .into_iter()
        .chain(web)
        .filter_map(|e| {
            let show = e.show.or(e.embedded.map(|x| x.show))?;
            Some(Airing {
                show_id: show.id.to_string(),
                show: show.name,
                season: e.season,
                episode: e.number,
                episode_title: e.name,
                date: e
                    .airdate
                    .filter(|d| !d.is_empty())
                    .unwrap_or_else(|| date.to_owned()),
                genres: show.genres,
                network: show.network.or(show.web_channel).map(|c| c.name),
                poster_url: image(show.image),
                overview: text(show.summary),
                premiered: show.premiered,
                weight: show.weight.unwrap_or(0),
            })
        })
        .collect())
}

/// Shows matching a name, best first, for picking one by hand.
pub async fn search_shows(http: &Http, query: &str) -> Result<Vec<Matched>> {
    let hits: Vec<FullHit> = get(http, "/search/shows", &[("q", query)])
        .await?
        .unwrap_or_default();
    Ok(hits.into_iter().map(|h| summary(h.show)).collect())
}

fn summary(show: Show) -> Matched {
    let mut external_ids = BTreeMap::from([("tvmaze".to_owned(), show.id.to_string())]);
    if let Some(tvdb) = show.externals.thetvdb {
        external_ids.insert("thetvdb".into(), tvdb.to_string());
    }
    if let Some(imdb) = show.externals.imdb {
        external_ids.insert("imdb".into(), imdb);
    }
    Matched {
        provider_id: show.id.to_string(),
        title: show.name,
        year: year_of(&show.premiered),
        overview: text(show.summary),
        air_date: show.premiered,
        genres: show.genres,
        external_ids,
        poster_url: image(show.image),
        backdrop_url: None,
    }
}

/// Show, seasons and episodes; `None` when TVmaze does not know the id.
pub async fn show(http: &Http, id: &str) -> Result<Option<ShowMatch>> {
    let Ok(id) = id.parse::<i64>() else {
        return Ok(None);
    };
    let Some(show): Option<Show> = get(http, &format!("/shows/{id}"), &[]).await? else {
        return Ok(None);
    };
    let seasons: Vec<Season> = get(http, &format!("/shows/{id}/seasons"), &[])
        .await?
        .unwrap_or_default();
    let episodes: Vec<Episode> = get(http, &format!("/shows/{id}/episodes"), &[("specials", "1")])
        .await?
        .unwrap_or_default();

    let show_match = summary(show);

    let seasons = seasons
        .into_iter()
        .map(|s| {
            let season = Matched {
                provider_id: format!("{}:{}", show_match.provider_id, s.number),
                title: format!("Season {}", s.number),
                year: year_of(&s.premiere_date),
                overview: text(s.summary),
                air_date: s.premiere_date,
                poster_url: image(s.image),
                ..Matched::default()
            };
            (s.number, season)
        })
        .collect();

    let mut special = 0;
    let episodes = episodes
        .into_iter()
        .map(|e| {
            let key = match e.number {
                Some(number) => (e.season, number),
                None => {
                    special += 1;
                    (0, special)
                }
            };
            let episode = Matched {
                provider_id: e.id.to_string(),
                title: e.name.unwrap_or_else(|| format!("Episode {}", key.1)),
                year: year_of(&e.airdate),
                overview: text(e.summary),
                air_date: e.airdate.filter(|d| !d.is_empty()),
                external_ids: BTreeMap::from([("tvmaze".to_owned(), e.id.to_string())]),
                poster_url: image(e.image),
                ..Matched::default()
            };
            (key, episode)
        })
        .collect();

    Ok(Some(ShowMatch {
        show: show_match,
        seasons,
        episodes,
    }))
}

#[derive(Deserialize)]
struct ShowExtras {
    #[serde(default)]
    rating: Rating,
    network: Option<Network>,
    #[serde(rename = "webChannel")]
    web_channel: Option<Network>,
    #[serde(rename = "averageRuntime")]
    average_runtime: Option<i64>,
    #[serde(rename = "_embedded", default)]
    embedded: Embedded,
}

#[derive(Deserialize, Default)]
struct Rating {
    average: Option<f64>,
}

#[derive(Deserialize)]
struct Network {
    name: String,
}

#[derive(Deserialize, Default)]
struct Embedded {
    #[serde(default)]
    cast: Vec<CastEntry>,
}

#[derive(Deserialize)]
struct CastEntry {
    person: Person,
    character: Option<Character>,
}

#[derive(Deserialize)]
struct Person {
    id: i64,
    name: String,
    image: Option<Image>,
}

#[derive(Deserialize)]
struct Character {
    name: String,
}

/// A show's score, network, runtime and cast (TVmaze has no crew credits for shows).
pub async fn show_details(http: &Http, id: &str) -> Result<Option<Details>> {
    let Some(show): Option<ShowExtras> =
        get(http, &format!("/shows/{id}"), &[("embed", "cast")]).await?
    else {
        return Ok(None);
    };
    let credits = show
        .embedded
        .cast
        .into_iter()
        .take(MAX_ACTORS)
        .map(|c| Credit {
            name: c.person.name,
            role: CreditRole::Actor,
            character: c.character.map(|c| c.name).unwrap_or_default(),
            photo_url: image(c.person.image),
            ids: PersonIds {
                tvmaze: Some(c.person.id.to_string()),
                ..PersonIds::default()
            },
        })
        .collect();
    Ok(Some(Details {
        runtime: show.average_runtime.filter(|r| *r > 0),
        studios: show
            .network
            .or(show.web_channel)
            .map(|n| n.name)
            .into_iter()
            .collect(),
        scores: show
            .rating
            .average
            .map(|value| Score {
                source: "tvmaze".into(),
                value,
                max: 10.0,
                votes: None,
            })
            .into_iter()
            .collect(),
        credits,
        ..Details::default()
    }))
}

/// TVmaze id of the show with this TVDB (`thetvdb`) or IMDb (`imdb`) id.
pub async fn lookup(http: &Http, source: &str, id: &str) -> Result<Option<String>> {
    let found: Option<ShowRef> = get(http, "/lookup/shows", &[(source, id)]).await?;
    Ok(found.map(|s| s.id.to_string()))
}
