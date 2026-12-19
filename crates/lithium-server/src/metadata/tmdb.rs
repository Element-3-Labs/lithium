//! TMDB (movies). Requires the user's API key: v3 keys as `api_key`, v4 read tokens as bearer.

use anyhow::Result;
use serde::Deserialize;

use super::details::{Credit, CreditRole, Details, MAX_ACTORS, PersonIds, Score};
use super::{Http, Matched};

#[derive(Deserialize, Default)]
struct Search {
    results: Vec<SearchResult>,
}

#[derive(Deserialize)]
struct SearchResult {
    id: i64,
    release_date: Option<String>,
    #[serde(default)]
    title: String,
    original_title: Option<String>,
    overview: Option<String>,
    poster_path: Option<String>,
    popularity: Option<f64>,
}

#[derive(Deserialize)]
struct Movie {
    id: i64,
    title: String,
    original_title: Option<String>,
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

/// Movies for a title, for scoring (`scoring::pick`) or picking by hand: searched with the year
/// when there is one and without it (a file's year can be a remaster's), merged in TMDB's order.
pub async fn movie_candidates(
    http: &Http,
    key: &str,
    language: &str,
    title: &str,
    year: Option<i64>,
) -> Result<Vec<Matched>> {
    let mut found: Vec<Matched> = Vec::new();
    for attempt in year.map(Some).into_iter().chain([None]) {
        let mut request = get(http, key, "/search/movie", language).query(&[("query", title)]);
        if let Some(year) = attempt {
            request = request.query(&[("year", year.to_string())]);
        }
        let search: Search = http.json(request).await?.unwrap_or_default();
        for r in search.results {
            if found.iter().any(|m| m.provider_id == r.id.to_string()) {
                continue;
            }
            let release = non_empty(r.release_date);
            found.push(Matched {
                provider_id: r.id.to_string(),
                year: release.as_deref().and_then(|d| d.get(..4)?.parse().ok()),
                original_title: non_empty(r.original_title).filter(|o| *o != r.title),
                title: r.title,
                overview: non_empty(r.overview),
                air_date: release,
                external_ids: std::collections::BTreeMap::from([(
                    "tmdb".to_owned(),
                    r.id.to_string(),
                )]),
                poster_url: non_empty(r.poster_path)
                    .map(|p| format!("{}{p}", http.urls.tmdb_images)),
                popularity: r.popularity.unwrap_or(0.0),
                ..Default::default()
            });
        }
    }
    Ok(found)
}

/// Movies matching a title, best first, for picking one by hand.
pub async fn search_movies(
    http: &Http,
    key: &str,
    language: &str,
    query: &str,
) -> Result<Vec<Matched>> {
    movie_candidates(http, key, language, query, None).await
}

/// A movie's runtime in minutes, to compare with a file's length.
pub async fn movie_runtime(
    http: &Http,
    key: &str,
    language: &str,
    id: &str,
) -> Result<Option<i64>> {
    #[derive(Deserialize)]
    struct Runtime {
        runtime: Option<i64>,
    }
    let Ok(id) = id.parse::<i64>() else {
        return Ok(None);
    };
    let movie: Option<Runtime> = http
        .json(get(http, key, &format!("/movie/{id}"), language))
        .await?;
    Ok(movie.and_then(|m| m.runtime).filter(|r| *r > 0))
}

/// A movie coming out, for the discover calendar.
#[derive(Debug, Clone)]
pub struct Upcoming {
    pub provider_id: String,
    pub title: String,
    pub date: String,
    pub overview: Option<String>,
    pub poster_url: Option<String>,
    pub genres: Vec<String>,
}

#[derive(Deserialize, Default)]
struct DiscoverPage {
    #[serde(default)]
    results: Vec<DiscoverMovie>,
}

#[derive(Deserialize)]
struct DiscoverMovie {
    id: i64,
    #[serde(default)]
    title: String,
    release_date: Option<String>,
    overview: Option<String>,
    poster_path: Option<String>,
    #[serde(default)]
    genre_ids: Vec<i64>,
}

/// Genre names by id.
pub async fn movie_genres(
    http: &Http,
    key: &str,
    language: &str,
) -> Result<std::collections::HashMap<i64, String>> {
    #[derive(Deserialize, Default)]
    struct Genres {
        #[serde(default)]
        genres: Vec<Genre>,
    }
    #[derive(Deserialize)]
    struct Genre {
        id: i64,
        name: String,
    }
    let found: Genres = http
        .json(get(http, key, "/genre/movie/list", language))
        .await?
        .unwrap_or_default();
    Ok(found.genres.into_iter().map(|g| (g.id, g.name)).collect())
}

/// Movies coming out in cinemas or digitally in `region` between two days, most popular first.
pub async fn discover_movies(
    http: &Http,
    key: &str,
    language: &str,
    region: &str,
    from: &str,
    to: &str,
) -> Result<Vec<Upcoming>> {
    let genres = movie_genres(http, key, language).await?;
    let mut out = Vec::new();
    for page in ["1", "2"] {
        let request = get(http, key, "/discover/movie", language).query(&[
            ("region", region),
            ("release_date.gte", from),
            ("release_date.lte", to),
            ("with_release_type", "2|3|4"),
            ("sort_by", "popularity.desc"),
            ("page", page),
        ]);
        let found: DiscoverPage = http.json(request).await?.unwrap_or_default();
        let done = found.results.len() < 20;
        out.extend(found.results.into_iter().filter_map(|m| {
            Some(Upcoming {
                provider_id: m.id.to_string(),
                date: non_empty(m.release_date)?.get(..10)?.to_owned(),
                title: m.title,
                overview: non_empty(m.overview),
                poster_url: non_empty(m.poster_path)
                    .map(|p| format!("{}{p}", http.urls.tmdb_images)),
                genres: m
                    .genre_ids
                    .iter()
                    .filter_map(|g| genres.get(g).cloned())
                    .collect(),
            })
        }));
        if done {
            break;
        }
    }
    Ok(out)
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
            original_title: non_empty(m.original_title).filter(|o| *o != m.title),
            title: m.title,
            year: release.as_deref().and_then(|d| d.get(..4)?.parse().ok()),
            overview: non_empty(m.overview),
            air_date: release,
            genres: m.genres.into_iter().map(|g| g.name).collect(),
            external_ids,
            poster_url: image(m.poster_path),
            backdrop_url: image(m.backdrop_path),
            ..Default::default()
        }
    }))
}

/// A movie's alternative titles (other countries, working titles).
pub async fn alternative_titles(http: &Http, key: &str, id: &str) -> Result<Vec<String>> {
    #[derive(Deserialize)]
    struct Titles {
        #[serde(default)]
        titles: Vec<Title>,
    }
    #[derive(Deserialize)]
    struct Title {
        title: String,
    }
    let Ok(id) = id.parse::<i64>() else {
        return Ok(Vec::new());
    };
    let found: Option<Titles> = http
        .json(get(
            http,
            key,
            &format!("/movie/{id}/alternative_titles"),
            "en-US",
        ))
        .await?;
    Ok(found
        .map(|t| t.titles.into_iter().map(|t| t.title).collect())
        .unwrap_or_default())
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
    #[serde(rename = "type", default)]
    kind: i64,
    release_date: Option<String>,
}

/// When a movie comes out, as `YYYY-MM-DD`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ReleaseDates {
    pub cinema: Option<String>,
    pub digital: Option<String>,
    pub physical: Option<String>,
}

/// The country of a language tag (`en-US` → `US`), else `US`.
pub fn region(language: &str) -> String {
    language
        .split_once('-')
        .map(|(_, r)| r.to_ascii_uppercase())
        .filter(|r| r.len() == 2)
        .unwrap_or_else(|| "US".into())
}

/// Cinema (limited or wide), digital and physical release dates in `region`; for a type the
/// region lacks, the earliest date anywhere.
pub async fn release_dates(http: &Http, key: &str, id: &str, region: &str) -> Result<ReleaseDates> {
    let Ok(id) = id.parse::<i64>() else {
        return Ok(ReleaseDates::default());
    };
    let found: Option<Results<CountryReleases>> = http
        .json(get(
            http,
            key,
            &format!("/movie/{id}/release_dates"),
            "en-US",
        ))
        .await?;
    Ok(pick_dates(
        &found.map_or_else(Vec::new, |r| r.results),
        region,
    ))
}

fn pick_dates(countries: &[CountryReleases], region: &str) -> ReleaseDates {
    let earliest = |kinds: &[i64], only: Option<&str>| {
        countries
            .iter()
            .filter(|c| only.is_none_or(|r| c.iso_3166_1 == r))
            .flat_map(|c| &c.release_dates)
            .filter(|r| kinds.contains(&r.kind))
            .filter_map(|r| r.release_date.as_deref()?.get(..10).map(str::to_owned))
            .min()
    };
    let date = |kinds: &[i64]| earliest(kinds, Some(region)).or_else(|| earliest(kinds, None));
    ReleaseDates {
        cinema: date(&[2, 3]),
        digital: date(&[4]),
        physical: date(&[5]),
    }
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

#[derive(Deserialize)]
struct Named {
    name: String,
}

#[derive(Deserialize)]
struct CastMember {
    id: i64,
    name: String,
    #[serde(default)]
    character: Option<String>,
    profile_path: Option<String>,
    /// TV aggregate credits: one entry per character played.
    #[serde(default)]
    roles: Vec<CharacterRole>,
}

#[derive(Deserialize)]
struct CharacterRole {
    #[serde(default)]
    character: String,
}

#[derive(Deserialize)]
struct CrewMember {
    id: i64,
    name: String,
    #[serde(default)]
    job: String,
    #[serde(default)]
    department: String,
    profile_path: Option<String>,
}

#[derive(Deserialize, Default)]
struct Credits {
    #[serde(default)]
    cast: Vec<CastMember>,
    #[serde(default)]
    crew: Vec<CrewMember>,
}

#[derive(Deserialize, Default)]
struct Videos {
    #[serde(default)]
    results: Vec<Video>,
}

#[derive(Deserialize)]
struct Video {
    site: String,
    #[serde(rename = "type")]
    kind: String,
    key: String,
    #[serde(default)]
    official: bool,
}

/// The YouTube key of a title's trailer: an official one first (core `trailerOf`).
fn trailer_of(videos: Videos) -> Option<String> {
    let trailers: Vec<Video> = videos
        .results
        .into_iter()
        .filter(|v| v.site == "YouTube" && v.kind == "Trailer")
        .collect();
    let official = trailers.iter().position(|v| v.official).unwrap_or(0);
    trailers.into_iter().nth(official).map(|v| v.key)
}

/// Videos in the server's language first, then English, then those without one.
fn video_languages(language: &str) -> String {
    let short = language.split('-').next().unwrap_or("en");
    if short == "en" {
        "en,null".into()
    } else {
        format!("{short},en,null")
    }
}

#[derive(Deserialize)]
struct MovieDetails {
    #[serde(default)]
    videos: Videos,
    belongs_to_collection: Option<BoxSet>,
    runtime: Option<i64>,
    tagline: Option<String>,
    vote_average: Option<f64>,
    vote_count: Option<i64>,
    #[serde(default)]
    production_companies: Vec<Named>,
    #[serde(default)]
    credits: Credits,
    release_dates: Option<Results<CountryReleases>>,
}

#[derive(Deserialize)]
struct BoxSet {
    id: i64,
    name: String,
}

#[derive(Deserialize)]
struct TvDetails {
    #[serde(default)]
    videos: Videos,
    tagline: Option<String>,
    vote_average: Option<f64>,
    vote_count: Option<i64>,
    #[serde(default)]
    episode_run_time: Vec<i64>,
    #[serde(default)]
    networks: Vec<Named>,
    #[serde(default)]
    created_by: Vec<CrewMember>,
    #[serde(default)]
    aggregate_credits: Credits,
    content_ratings: Option<Results<CountryRating>>,
}

/// Person photos are fetched at 342 px wide rather than the original size.
fn person_photo(http: &Http, path: Option<String>) -> Option<String> {
    non_empty(path).map(|p| format!("{}{p}", http.urls.tmdb_images.replace("/original", "/w342")))
}

fn person(
    http: &Http,
    id: i64,
    name: String,
    role: CreditRole,
    character: String,
    photo: Option<String>,
) -> Credit {
    Credit {
        name,
        role,
        character,
        photo_url: person_photo(http, photo),
        ids: PersonIds {
            tmdb: Some(id.to_string()),
            ..PersonIds::default()
        },
    }
}

fn tmdb_score(average: Option<f64>, votes: Option<i64>) -> Vec<Score> {
    match (average, votes) {
        (Some(value), Some(votes)) if votes > 0 => vec![Score {
            source: "tmdb".into(),
            value: (value * 10.0).round() / 10.0,
            max: 10.0,
            votes: Some(votes),
        }],
        _ => Vec::new(),
    }
}

fn actors(http: &Http, cast: Vec<CastMember>) -> impl Iterator<Item = Credit> + '_ {
    cast.into_iter().take(MAX_ACTORS).map(move |c| {
        let character = c
            .character
            .or_else(|| {
                c.roles
                    .into_iter()
                    .map(|r| r.character)
                    .find(|r| !r.is_empty())
            })
            .unwrap_or_default();
        person(
            http,
            c.id,
            c.name,
            CreditRole::Actor,
            character,
            c.profile_path,
        )
    })
}

/// Directors and writers from a crew list, each person once per role.
fn crew(http: &Http, crew: Vec<CrewMember>) -> Vec<Credit> {
    let mut credits: Vec<Credit> = Vec::new();
    for member in crew {
        let role = match (member.job.as_str(), member.department.as_str()) {
            ("Director", _) => CreditRole::Director,
            ("Screenplay" | "Writer" | "Story" | "Novel" | "Author", _) | (_, "Writing") => {
                CreditRole::Writer
            }
            _ => continue,
        };
        let id = Some(member.id.to_string());
        if !credits.iter().any(|c| c.role == role && c.ids.tmdb == id) {
            credits.push(person(
                http,
                member.id,
                member.name,
                role,
                String::new(),
                member.profile_path,
            ));
        }
    }
    credits
}

/// Details of a TMDB movie: runtime, tagline, studios, score, certifications, cast and crew.
pub async fn movie_details(
    http: &Http,
    key: &str,
    language: &str,
    id: &str,
) -> Result<Option<Details>> {
    let request = get(http, key, &format!("/movie/{id}"), language).query(&[
        ("append_to_response", "credits,release_dates,videos"),
        ("include_video_language", &video_languages(language)),
    ]);
    let Some(movie): Option<MovieDetails> = http.json(request).await? else {
        return Ok(None);
    };
    let ratings = movie
        .release_dates
        .map_or_else(Vec::new, |r| r.results)
        .into_iter()
        .flat_map(|country| {
            country
                .release_dates
                .into_iter()
                .filter(|r| !r.certification.trim().is_empty())
                .map(move |r| (country.iso_3166_1.clone(), r.certification))
        })
        .collect();
    let mut credits: Vec<Credit> = actors(http, movie.credits.cast).collect();
    credits.extend(crew(http, movie.credits.crew));
    Ok(Some(Details {
        runtime: movie.runtime.filter(|r| *r > 0),
        tagline: non_empty(movie.tagline),
        studios: movie
            .production_companies
            .into_iter()
            .map(|c| c.name)
            .take(3)
            .collect(),
        scores: tmdb_score(movie.vote_average, movie.vote_count),
        credits,
        ratings,
        trailer: trailer_of(movie.videos),
        collection: movie
            .belongs_to_collection
            .map(|c| (c.id.to_string(), c.name)),
    }))
}

/// Details of a show on TMDB, found by its TVDB or IMDb id; `None` when TMDB doesn't know it.
pub async fn show_details(
    http: &Http,
    key: &str,
    language: &str,
    tvdb: Option<&str>,
    imdb: Option<&str>,
) -> Result<Option<Details>> {
    let mut tv_id = None;
    for (id, source) in [(tvdb, "tvdb_id"), (imdb, "imdb_id")] {
        let Some(id) = id else { continue };
        let request =
            get(http, key, &format!("/find/{id}"), language).query(&[("external_source", source)]);
        let found: Found = http.json(request).await?.unwrap_or_default();
        if let Some(tv) = found.tv_results.first() {
            tv_id = Some(tv.id);
            break;
        }
    }
    let Some(tv_id) = tv_id else { return Ok(None) };
    let request = get(http, key, &format!("/tv/{tv_id}"), language).query(&[
        (
            "append_to_response",
            "aggregate_credits,content_ratings,videos",
        ),
        ("include_video_language", &video_languages(language)),
    ]);
    let Some(show): Option<TvDetails> = http.json(request).await? else {
        return Ok(None);
    };
    let mut credits: Vec<Credit> = actors(http, show.aggregate_credits.cast).collect();
    credits.extend(show.created_by.into_iter().map(|c| {
        person(
            http,
            c.id,
            c.name,
            CreditRole::Creator,
            String::new(),
            c.profile_path,
        )
    }));
    // Aggregate crew lists every episode's writers; creators stand for the show.
    Ok(Some(Details {
        runtime: show.episode_run_time.first().copied().filter(|r| *r > 0),
        tagline: non_empty(show.tagline),
        studios: show.networks.into_iter().map(|n| n.name).take(3).collect(),
        scores: tmdb_score(show.vote_average, show.vote_count),
        credits,
        ratings: show
            .content_ratings
            .map_or_else(Vec::new, |r| r.results)
            .into_iter()
            .filter(|r| !r.rating.trim().is_empty())
            .map(|r| (r.iso_3166_1, r.rating))
            .collect(),
        trailer: trailer_of(show.videos),
        collection: None,
    }))
}

#[derive(Deserialize, Default)]
struct FoundMovies {
    #[serde(default)]
    movie_results: Vec<FoundTv>,
}

/// TMDB id of the movie with this IMDb id.
pub async fn find_movie(
    http: &Http,
    key: &str,
    language: &str,
    imdb: &str,
) -> Result<Option<String>> {
    let request =
        get(http, key, &format!("/find/{imdb}"), language).query(&[("external_source", "imdb_id")]);
    let found: FoundMovies = http.json(request).await?.unwrap_or_default();
    Ok(found.movie_results.first().map(|m| m.id.to_string()))
}

#[derive(Deserialize, Default)]
struct TvExternalIds {
    tvdb_id: Option<i64>,
    imdb_id: Option<String>,
}

/// TheTVDB and IMDb ids of a TMDB show (either may be missing).
pub async fn tv_ids(http: &Http, key: &str, id: &str) -> Result<(Option<String>, Option<String>)> {
    let request = get(http, key, &format!("/tv/{id}/external_ids"), "en-US");
    let ids: TvExternalIds = http.json(request).await?.unwrap_or_default();
    Ok((ids.tvdb_id.map(|i| i.to_string()), non_empty(ids.imdb_id)))
}

#[derive(Deserialize, Default)]
struct ListPage {
    #[serde(default)]
    results: Vec<ListEntry>,
    #[serde(default)]
    total_pages: i64,
}

#[derive(Deserialize)]
struct ListEntry {
    id: i64,
}

/// The TMDB ids on page `page` of a list (`/movie/popular`, `/trending/tv/week`…), and whether
/// the list has more pages.
pub async fn list(http: &Http, key: &str, path: &str, page: i64) -> Result<(Vec<i64>, bool)> {
    let request = get(http, key, path, "en-US").query(&[("page", page.to_string())]);
    let found: ListPage = http.json(request).await?.unwrap_or_default();
    Ok((
        found.results.into_iter().map(|e| e.id).collect(),
        page < found.total_pages,
    ))
}

/// A title's name, summary and tagline in one language (empty where TMDB has none in it).
#[derive(Debug, Default, PartialEq)]
pub struct Text {
    pub title: Option<String>,
    pub overview: Option<String>,
    pub tagline: Option<String>,
}

#[derive(Deserialize, Default)]
struct TextFields {
    title: Option<String>,
    name: Option<String>,
    overview: Option<String>,
    tagline: Option<String>,
}

impl From<TextFields> for Text {
    fn from(f: TextFields) -> Self {
        Text {
            title: non_empty(f.title.or(f.name)),
            overview: non_empty(f.overview),
            tagline: non_empty(f.tagline),
        }
    }
}

/// A movie's (`kind` "movie") or a show's ("tv") text in `language`; `None` when TMDB doesn't know it.
pub async fn text(
    http: &Http,
    key: &str,
    language: &str,
    kind: &str,
    id: &str,
) -> Result<Option<Text>> {
    let fields: Option<TextFields> = http
        .json(get(http, key, &format!("/{kind}/{id}"), language))
        .await?;
    Ok(fields.map(Text::from))
}

#[derive(Deserialize, Default)]
struct SeasonFields {
    name: Option<String>,
    overview: Option<String>,
    #[serde(default)]
    episodes: Vec<EpisodeFields>,
}

#[derive(Deserialize)]
struct EpisodeFields {
    episode_number: i64,
    name: Option<String>,
    overview: Option<String>,
}

/// A season's text in `language`, and its episodes' by number; `None` when TMDB doesn't have it.
pub async fn season_text(
    http: &Http,
    key: &str,
    language: &str,
    show: &str,
    number: i64,
) -> Result<Option<(Text, Vec<(i64, Text)>)>> {
    let season: Option<SeasonFields> = http
        .json(get(
            http,
            key,
            &format!("/tv/{show}/season/{number}"),
            language,
        ))
        .await?;
    Ok(season.map(|s| {
        let episodes = s
            .episodes
            .into_iter()
            .map(|e| {
                (
                    e.episode_number,
                    Text {
                        title: non_empty(e.name),
                        overview: non_empty(e.overview),
                        tagline: None,
                    },
                )
            })
            .collect();
        (
            Text {
                title: non_empty(s.name),
                overview: non_empty(s.overview),
                tagline: None,
            },
            episodes,
        )
    }))
}

#[derive(Deserialize, Default)]
struct FoundShows {
    #[serde(default)]
    tv_results: Vec<FoundTv>,
}

/// TMDB id of the show with this IMDb (`source` "imdb_id") or TheTVDB ("tvdb_id") id.
pub async fn find_show(http: &Http, key: &str, source: &str, id: &str) -> Result<Option<String>> {
    let request =
        get(http, key, &format!("/find/{id}"), "en-US").query(&[("external_source", source)]);
    let found: FoundShows = http.json(request).await?.unwrap_or_default();
    Ok(found.tv_results.first().map(|s| s.id.to_string()))
}
