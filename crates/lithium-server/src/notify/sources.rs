//! What sends notifications. Requests, playlists and connection syncs call in where they happen;
//! downloads, scans and shares come from the event bus; free space and new versions from a
//! daily check.

use std::collections::BTreeMap;
use std::time::Duration;

use serde_json::Value;

use super::{Audience, Heading, Listing, NewTitle, Notice, Part, send};
use crate::AppState;
use crate::auth::NOW;

fn notice(
    key: &'static str,
    audience: Audience,
    title: impl Into<String>,
    body: impl Into<String>,
) -> Notice {
    Notice {
        key,
        audience,
        title: title.into(),
        body: body.into(),
        link: None,
        item: None,
        library: None,
        emoji: super::emoji(key),
        pictures: Vec::new(),
        image: None,
        listing: None,
    }
}

/// A notice listing new titles, worded for all of them (each person gets their own wording).
fn listing(
    key: &'static str,
    audience: Audience,
    library: i64,
    titles: Vec<NewTitle>,
    heading: Heading,
) -> Notice {
    let listing = Listing { titles, heading };
    let (title, body) = listing.words(&listing.titles.iter().collect::<Vec<_>>());
    let mut told = notice(key, audience, title, body);
    told.library = Some(library);
    told.pictures = listing.titles.iter().map(|t| t.id).collect();
    told.listing = Some(listing);
    told
}

fn logged(what: &str, result: sqlx::Result<()>) {
    if let Err(e) = result {
        tracing::warn!(error = %e, "notifications: {what}");
    }
}

/// A decided request: who asked, the title, its status and the reason given.
type Decided = (i64, String, String, Option<String>);

/// "Request accepted" or "Request declined", to the person who asked.
pub async fn request_decided(state: &AppState, id: i64) {
    let row: sqlx::Result<Option<Decided>> =
        sqlx::query_as("SELECT user_id, title, status, reason FROM requests WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await;
    let Ok(Some((user, title, status, reason))) = row else {
        return;
    };
    let (heading, body) = match status.as_str() {
        "accepted" => ("Request accepted", title),
        "refused" => (
            "Request declined",
            reason.map(|r| format!("{title}: {r}")).unwrap_or(title),
        ),
        _ => return,
    };
    let mut told = notice(
        "request.decided",
        Audience::Users(vec![user]),
        heading,
        body,
    );
    if status == "refused" {
        told.emoji = "🚫";
    }
    told.link = Some("/requests".into());
    send(state, told).await;
}

/// "New request", to admins, while it waits for one of them.
pub async fn request_new(state: &AppState, id: i64) {
    let row: sqlx::Result<Option<(String, String)>> = sqlx::query_as(
        "SELECT u.display_name, r.title FROM requests r JOIN users u ON u.id = r.user_id
         WHERE r.id = ? AND r.status = 'pending'",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await;
    if let Ok(Some((who, title))) = row {
        send(
            state,
            notice(
                "request.new",
                Audience::Admins,
                "New request",
                format!("{who} asked for {title}"),
            ),
        )
        .await;
    }
}

/// "Request available" for accepted requests whose title is now in a library, once each.
async fn requests_available(state: &AppState) -> sqlx::Result<()> {
    let arrived: Vec<(i64, i64, String, i64)> = sqlx::query_as(
        "SELECT * FROM (SELECT r.id, r.user_id, r.title,
            (SELECT i.id FROM items i WHERE i.kind = r.kind
               AND json_extract(i.external_ids, '$.' || r.provider) = r.provider_id
             ORDER BY i.id LIMIT 1) AS item
          FROM requests r WHERE r.status = 'accepted' AND r.available_told_at IS NULL)
         WHERE item IS NOT NULL",
    )
    .fetch_all(&state.db)
    .await?;
    let mut announced = std::collections::HashSet::new();
    for (id, user, title, item) in arrived {
        let marked = sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE requests SET available_told_at = {NOW} WHERE id = ? AND available_told_at IS NULL"
        )))
        .bind(id)
        .execute(&state.db)
        .await?;
        if marked.rows_affected() == 1 {
            let mut told = notice(
                "request.available",
                Audience::Users(vec![user]),
                "Request available",
                title.clone(),
            );
            told.link = Some(format!("/items/{item}"));
            told.item = Some(item);
            told.pictures = vec![item];
            send(state, told).await;
            // Its public twin for the server's channels, once per title, without who asked; not
            // for a title its library's coming new-titles notice announces.
            let coming: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM items i JOIN new_titles_pending w ON w.library_id = i.library_id
                 WHERE i.id = ? AND i.id > w.after_item)",
            )
            .bind(item)
            .fetch_one(&state.db)
            .await?;
            if !coming && announced.insert(item) {
                let mut public = notice(
                    "request.available",
                    Audience::Server,
                    "Now available",
                    title,
                );
                public.link = Some(format!("/items/{item}"));
                public.item = Some(item);
                public.pictures = vec![item];
                send(state, public).await;
            }
        }
    }
    Ok(())
}

/// "Shared with you", to someone a playlist was just shared with.
pub async fn playlist_shared(state: &AppState, playlist: i64, with: i64) {
    let row: sqlx::Result<Option<(String, String)>> = sqlx::query_as(
        "SELECT p.name, u.display_name FROM playlists p JOIN users u ON u.id = p.owner_id WHERE p.id = ?",
    )
    .bind(playlist)
    .fetch_optional(&state.db)
    .await;
    if let Ok(Some((name, owner))) = row {
        let mut told = notice(
            "shared.with_you",
            Audience::Users(vec![with]),
            "Shared with you",
            format!("{owner} shared the playlist {name}"),
        );
        told.link = Some(format!("/playlists/{playlist}"));
        send(state, told).await;
    }
}

/// "Server problem", to admins.
pub async fn problem(state: &AppState, title: impl Into<String>, body: impl Into<String>) {
    send(
        state,
        notice("server.problem", Audience::Admins, title, body),
    )
    .await;
}

/// Downloads, scans and shares from the event bus.
pub async fn on_event(state: &AppState, event: &Value) {
    let data = &event["data"];
    let result = match event["type"].as_str() {
        Some(kind @ ("download.imported" | "download.failed" | "download.stalled")) => {
            download(state, kind, data).await
        }
        Some("library.scan") if data["state"] == "finished" => scanned(state, data).await,
        Some("library.scan") if data["state"] == "failed" => {
            let name = library_name(state, data["library_id"].as_i64()).await;
            problem(
                state,
                "A scan failed",
                format!(
                    "{name}: {}",
                    data["error"].as_str().unwrap_or("unknown error")
                ),
            )
            .await;
            Ok(())
        }
        Some("metadata.updated") => {
            logged("new titles", flush_new(state).await);
            requests_available(state).await
        }
        Some("share.status") => share_status(state, data["id"].as_i64()).await,
        _ => Ok(()),
    };
    logged("an event", result);
}

/// "A share is offline", when one goes offline.
async fn share_status(state: &AppState, id: Option<i64>) -> sqlx::Result<()> {
    let Some(id) = id else { return Ok(()) };
    let health = state.shares.health(id);
    if health.state() != "offline" {
        return Ok(());
    }
    let name: Option<String> = sqlx::query_scalar("SELECT name FROM network_shares WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
    let why = health.failed.map(|(_, why)| why).unwrap_or_default();
    problem(
        state,
        "A share is offline",
        format!("{}: {why}", name.unwrap_or_else(|| "A share".into())),
    )
    .await;
    Ok(())
}

async fn library_name(state: &AppState, id: Option<i64>) -> String {
    sqlx::query_scalar("SELECT name FROM libraries WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "A library".into())
}

/// A download was imported: what it brought (its title, and the season and episodes with their
/// titles) waits to be told, read now while its wanted entry is still there.
pub async fn downloaded(state: &AppState, download_id: i64) -> sqlx::Result<()> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO downloads_told_pending (wanted_id, title, season, episode, name, at)
         SELECT w.id, w.title, d.season, e.value,
                (SELECT we.title FROM wanted_episodes we WHERE we.wanted_id = w.id
                   AND we.season = d.season AND we.episode = e.value), {NOW}
         FROM downloads d JOIN wanted w ON w.id = d.wanted_id
         LEFT JOIN json_each(CASE WHEN json_valid(d.episodes) THEN d.episodes ELSE '[]' END) e
         WHERE d.id = ?"
    )))
    .bind(download_id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// A download waiting to be told: its title, season, episode and the episode's title.
type Pending = (String, Option<i64>, Option<i64>, Option<String>);

/// Tells what downloads brought in: a movie at once, a show's episodes together once none of
/// its downloads has come in for the quiet window, or at most 6 hours after the first.
pub async fn flush_downloads(state: &AppState) -> sqlx::Result<()> {
    let quiet = state.notify.quiet.as_secs();
    let ready: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT wanted_id FROM downloads_told_pending GROUP BY wanted_id
         HAVING count(season) = 0
            OR max(at) <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{quiet} seconds')
            OR min(at) < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{LONGEST_WAIT_HOURS} hours')"
    )))
    .fetch_all(&state.db)
    .await?;
    for wanted in ready {
        // Taken once, even with two flushes at the same time.
        let parts: Vec<Pending> = sqlx::query_as(
            "DELETE FROM downloads_told_pending WHERE wanted_id = ?
             RETURNING title, season, episode, name",
        )
        .bind(wanted)
        .fetch_all(&state.db)
        .await?;
        let Some((title, ..)) = parts.first() else {
            continue;
        };
        let parts: Vec<_> = parts
            .iter()
            .map(|(_, season, episode, name)| (*season, *episode, name.clone()))
            .collect();
        let body = downloaded_line(title, &parts);
        send(
            state,
            notice("download.done", Audience::Admins, "Downloaded", body),
        )
        .await;
    }
    Ok(())
}

/// "The Wire", "The Wire, S1 E2: The Detail", "The Wire, S1 E1–E3, E5, Season 2".
fn downloaded_line(title: &str, parts: &[(Option<i64>, Option<i64>, Option<String>)]) -> String {
    if let [(Some(season), Some(episode), name)] = parts {
        return match name {
            Some(name) => format!("{title}, S{season} E{episode}: {name}"),
            None => format!("{title}, S{season} E{episode}"),
        };
    }
    // Season -> its episodes; None: the whole season.
    let mut seasons: BTreeMap<i64, Option<Vec<i64>>> = BTreeMap::new();
    for (season, episode, _) in parts {
        let Some(season) = season else { continue };
        let got = seasons.entry(*season).or_insert_with(|| Some(Vec::new()));
        match (got.as_mut(), episode) {
            (Some(episodes), Some(episode)) => episodes.push(*episode),
            (_, None) => *got = None,
            (None, Some(_)) => {}
        }
    }
    if seasons.is_empty() {
        return title.to_owned();
    }
    let said: Vec<String> = seasons
        .into_iter()
        .map(|(season, episodes)| match episodes {
            None => format!("Season {season}"),
            Some(mut episodes) => {
                episodes.sort_unstable();
                episodes.dedup();
                let mut runs: Vec<(i64, i64)> = Vec::new();
                for e in episodes {
                    match runs.last_mut() {
                        Some((_, last)) if *last + 1 == e => *last = e,
                        _ => runs.push((e, e)),
                    }
                }
                let runs: Vec<String> = runs
                    .into_iter()
                    .map(|(a, b)| {
                        if a == b {
                            format!("E{a}")
                        } else {
                            format!("E{a}–E{b}")
                        }
                    })
                    .collect();
                format!("S{season} {}", runs.join(", "))
            }
        })
        .collect();
    format!("{title}, {}", said.join(", "))
}

async fn download(state: &AppState, kind: &str, data: &Value) -> sqlx::Result<()> {
    if kind == "download.imported" && data["error"].is_null() {
        // What it brought was recorded by the import (see `downloaded`).
        return flush_downloads(state).await;
    }
    let name: Option<String> = sqlx::query_scalar(
        "SELECT coalesce(w.title, d.release_title, d.name) FROM downloads d
         LEFT JOIN wanted w ON w.id = d.wanted_id WHERE d.id = ?",
    )
    .bind(data["id"].as_i64())
    .fetch_optional(&state.db)
    .await?;
    let Some(name) = name else { return Ok(()) };
    let told = match (kind, data["error"].as_str()) {
        ("download.imported", Some(error)) => notice(
            "download.failed",
            Audience::Admins,
            "Import failed",
            format!("{name}: {error}"),
        ),
        ("download.stalled", _) => notice(
            "download.failed",
            Audience::Admins,
            "Download stuck: no peers",
            name,
        ),
        _ => notice("download.failed", Audience::Admins, "Download failed", name),
    };
    send(state, told).await;
    Ok(())
}

/// At most this many episodes are told one show at a time; past it, one summary per person.
const EPISODES_ONE_BY_ONE: i64 = 200;

/// New titles wait this long at most for their details (genres, age rating) before being told.
const DETAILS_WAIT_MINUTES: i64 = 30;

/// A library that keeps receiving has what came so far told after this long.
const LONGEST_WAIT_HOURS: i64 = 6;

/// A scan finished: its new titles wait for their details and for the library to go quiet;
/// requests now available are told.
async fn scanned(state: &AppState, data: &Value) -> sqlx::Result<()> {
    if let (Some(library), Some(after)) = (data["library_id"].as_i64(), data["after_item"].as_i64())
    {
        // Before the requests: a title its library will announce isn't also told "Now available".
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO new_titles_pending (library_id, after_item, first, since, last) VALUES (?, ?, ?, {NOW}, {NOW})
             ON CONFLICT (library_id) DO UPDATE SET after_item = min(after_item, excluded.after_item),
               first = first OR excluded.first, last = excluded.last"
        )))
        .bind(library)
        .bind(after)
        .bind(data["first"].as_bool().unwrap_or(false))
        .execute(&state.db)
        .await?;
    }
    requests_available(state).await?;
    flush_new(state).await
}

/// Tells the new titles of libraries gone quiet whose details are in (or that waited long
/// enough): a library's first scan in one line, else what's new, then new episodes. Several scans
/// waiting together are told once.
pub async fn flush_new(state: &AppState) -> sqlx::Result<()> {
    // A show downloaded in parts waits for its last part, and is told once.
    let quiet = state.notify.quiet.as_secs();
    let waiting: Vec<(i64, i64, bool)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT w.library_id, w.after_item, w.first FROM new_titles_pending w
         WHERE w.first OR w.since < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{LONGEST_WAIT_HOURS} hours')
            OR (coalesce(w.last, w.since) <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{quiet} seconds')
              AND (w.since < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{DETAILS_WAIT_MINUTES} minutes')
                OR NOT EXISTS (SELECT 1 FROM items i WHERE i.library_id = w.library_id AND i.id > w.after_item
                     AND i.kind IN ('movie', 'show', 'album') AND i.metadata_status = 'pending')))"
    )))
    .fetch_all(&state.db)
    .await?;
    for (library, after, first) in waiting {
        let upto: i64 = sqlx::query_scalar("SELECT coalesce(max(id), 0) FROM items")
            .fetch_one(&state.db)
            .await?;
        // Taken once, even with two flushes at the same time.
        let taken = sqlx::query(
            "DELETE FROM new_titles_pending WHERE library_id = ? AND after_item = ? AND first = ?",
        )
        .bind(library)
        .bind(after)
        .bind(first)
        .execute(&state.db)
        .await?;
        if taken.rows_affected() == 0 {
            continue;
        }
        if first {
            ready(state, library, after, upto).await?;
        } else {
            new_titles(state, library, after, upto).await?;
            new_episodes(state, library, after, upto).await?;
        }
    }
    Ok(())
}

/// The emoji of new titles in a library of `kind`.
fn library_emoji(kind: Option<&str>) -> &'static str {
    match kind {
        Some("movies") => "🍿",
        Some("shows") => "📺",
        Some("music") => "🎵",
        _ => super::emoji("library.new"),
    }
}

/// A library's titles in its list: movies, shows, albums, videos.
const LISTED: &str =
    "((i.parent_id IS NULL AND i.kind IN ('movie', 'show', 'video')) OR i.kind = 'album')";

/// How a title is known again when its files move: kind, title and year.
const TITLE_KEY: &str = "i.kind || '|' || lower(i.title) || '|' || coalesce(i.year, '')";

/// Episode `e` (in season `s`, of show `sh`) as told: "S01E03", or none without its number.
const EPISODE_CODE: &str = "CASE WHEN e.index_number IS NULL THEN NULL
    WHEN s.index_number IS NULL THEN printf('E%02d', e.index_number)
    ELSE printf('S%02dE%02d', s.index_number, e.index_number) END";

/// How an episode is known again when its file is replaced: its show's title and year, and its
/// season and episode (or title).
const EPISODE_KEY: &str = "'episode|' || lower(sh.title) || '|' || coalesce(sh.year, '') || '|'
    || coalesce(s.index_number, '') || '|' || coalesce(e.index_number, lower(e.title))";

/// The numbers of a few new episodes `code`, when all are known: "S01E03, S01E04".
const CODES: &str = "CASE WHEN count(code) = count(*) AND count(*) <= 10 THEN group_concat(code, ', ' ORDER BY code) END";

/// Episodes `e` with their season `s` (if any) and show `sh`.
const EPISODES: &str = "items e LEFT JOIN items s ON s.id = e.parent_id AND s.kind = 'season'
    JOIN items sh ON sh.id = coalesce(s.parent_id, e.parent_id)";

/// "Movies is ready: 2,000 titles", for a library's first scan; its titles count as told.
async fn ready(state: &AppState, library: i64, after: i64, upto: i64) -> sqlx::Result<()> {
    let (name, kind): (String, String) =
        match sqlx::query_as("SELECT name, kind FROM libraries WHERE id = ?")
            .bind(library)
            .fetch_optional(&state.db)
            .await?
        {
            Some(found) => found,
            None => return Ok(()),
        };
    let titles: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT i.id FROM items i WHERE i.library_id = ? AND i.id > ? AND i.id <= ? AND {LISTED}
         AND {} ORDER BY i.id DESC",
        crate::library::shown("i")
    )))
    .bind(library)
    .bind(after)
    .bind(upto)
    .fetch_all(&state.db)
    .await?;
    if titles.is_empty() {
        return Ok(());
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO announced_titles (library_id, key, at)
         SELECT ?1, {TITLE_KEY}, {NOW} FROM items i WHERE i.library_id = ?1 AND i.id > ?2 AND i.id <= ?3 AND {LISTED}
         ON CONFLICT DO UPDATE SET at = excluded.at"
    )))
    .bind(library)
    .bind(after)
    .bind(upto)
    .execute(&state.db)
    .await?;
    let count = titles.len();
    let mut told = notice(
        "library.new",
        Audience::Everyone,
        format!("{name} is ready"),
        if count == 1 {
            "1 title".to_owned()
        } else {
            format!("{} titles", thousands(count))
        },
    );
    told.emoji = library_emoji(Some(&kind));
    told.library = Some(library);
    told.pictures = titles.into_iter().take(4).collect();
    send(state, told).await;
    Ok(())
}

/// "2,000".
fn thousands(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// A new title as listed: its row.
type NewRow = (
    i64,
    String,
    String,
    Option<i64>,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
);

/// "N new in <library>": movies, shows, new seasons of shows already there, albums and videos
/// added in (`after`, `upto`], except those told in the last 30 days (moved files).
async fn new_titles(state: &AppState, library: i64, after: i64, upto: i64) -> sqlx::Result<()> {
    let rows: Vec<NewRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, i.kind, i.title, i.index_number, i.genres, p.title, p.genres,
           -- A show or season come with one episode is told with it: \"Dexter, S01E01\".
           (SELECT CASE WHEN count(*) = 1 THEN max({EPISODE_CODE}) END FROM {EPISODES}
             WHERE e.kind = 'episode' AND (e.parent_id = i.id OR s.parent_id = i.id))
         FROM items i LEFT JOIN items p ON p.id = i.parent_id
         WHERE i.library_id = ?1 AND i.id > ?2 AND i.id <= ?3
           AND ({LISTED} OR (i.kind = 'season' AND i.parent_id <= ?2))
           AND NOT EXISTS (SELECT 1 FROM announced_titles a WHERE a.library_id = ?1
                 AND a.key = {TITLE_KEY} AND a.at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days'))
         ORDER BY i.id"
    )))
    .bind(library)
    .bind(after)
    .bind(upto)
    .fetch_all(&state.db)
    .await?;
    sqlx::query(
        "DELETE FROM announced_titles WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')",
    )
    .execute(&state.db)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO announced_titles (library_id, key, at)
         SELECT ?1, {TITLE_KEY}, {NOW} FROM items i WHERE i.library_id = ?1 AND i.id > ?2 AND i.id <= ?3 AND {LISTED}
         ON CONFLICT DO UPDATE SET at = excluded.at"
    )))
    .bind(library)
    .bind(after)
    .bind(upto)
    .execute(&state.db)
    .await?;
    let genres = |json: &str| serde_json::from_str::<Vec<String>>(json).unwrap_or_default();
    let titles: Vec<NewTitle> = rows
        .into_iter()
        .filter_map(
            |(id, kind, title, index, own, parent, parent_genres, episode)| {
                let parent_genres = parent_genres.as_deref().map(genres).unwrap_or_default();
                let (listed, part, genres) = match kind.as_str() {
                    "movie" => (title.clone(), Part::Movie, genres(&own)),
                    "show" => (title.clone(), Part::Show, genres(&own)),
                    "video" => (title.clone(), Part::Video, genres(&own)),
                    "album" => {
                        let own = genres(&own);
                        let named = match &parent {
                            Some(artist) => format!("{title} ({artist})"),
                            None => title.clone(),
                        };
                        (
                            named,
                            Part::Album,
                            if own.is_empty() { parent_genres } else { own },
                        )
                    }
                    "season" if index == Some(0) => (
                        format!("{}, specials", parent.as_deref().unwrap_or(&title)),
                        Part::Special,
                        parent_genres,
                    ),
                    "season" => (
                        format!(
                            "{}, {}",
                            parent.as_deref().unwrap_or_default(),
                            title.to_lowercase()
                        ),
                        Part::Season,
                        parent_genres,
                    ),
                    _ => return None,
                };
                Some(NewTitle {
                    id,
                    library,
                    title: match &episode {
                        Some(code) => format!("{listed}, {code}"),
                        None => listed,
                    },
                    name: title,
                    of: parent,
                    codes: episode,
                    part,
                    genres,
                    episodes: 0,
                })
            },
        )
        .collect();
    if titles.is_empty() {
        return Ok(());
    }
    let (name, kind): (String, String) =
        sqlx::query_as("SELECT name, kind FROM libraries WHERE id = ?")
            .bind(library)
            .fetch_one(&state.db)
            .await?;
    let mut told = listing(
        "library.new",
        Audience::Everyone,
        library,
        titles,
        Heading::NewIn(name),
    );
    told.emoji = library_emoji(Some(&kind));
    send(state, told).await;
    Ok(())
}

/// "A, B, C and 4 more".
pub fn listed(names: &[String]) -> String {
    match names.len() {
        0..=3 => names.join(", "),
        n => format!("{} and {} more", names[..3].join(", "), n - 3),
    }
}

/// A show with new episodes: its id, title, genres, how many, and their numbers ("S01E03, S01E04").
type NewShow = (i64, String, String, i64, Option<String>);

/// New episodes, to the people who follow their show, and to the server's channels.
// shortcut: "follows" means played an episode in the last 90 days or had the show requested; a
// per-person "follow" switch would replace that guess.
async fn new_episodes(state: &AppState, library: i64, after: i64, upto: i64) -> sqlx::Result<()> {
    let show_of = |alias: &str| {
        format!(
            "coalesce((SELECT s.parent_id FROM items s WHERE s.id = {alias}.parent_id AND s.kind = 'season'), {alias}.parent_id)"
        )
    };
    let new = format!(
        // A new show's or season's episodes are part of its own line in "N new in …"; an
        // episode found again (its file replaced) was told already.
        "new AS (SELECT sh.id AS show, {EPISODE_CODE} AS code FROM {EPISODES}
                 WHERE e.library_id = ?1 AND e.kind = 'episode' AND e.id > ?2 AND e.id <= ?3
                   AND e.parent_id <= ?2
                   AND NOT EXISTS (SELECT 1 FROM announced_titles a WHERE a.library_id = ?1
                     AND a.key = {EPISODE_KEY} AND a.at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')))"
    );
    let sql = format!(
        "WITH {new},
              counted AS (SELECT show, count(*) AS n, {CODES} AS codes FROM new GROUP BY show),
              fans AS (
                SELECT p.user_id, {played_show} AS show FROM plays p JOIN items pe ON pe.id = p.item_id
                 WHERE pe.kind = 'episode' AND p.started_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days')
                UNION
                SELECT r.user_id, i.id FROM requests r JOIN items i ON i.kind = 'show'
                   AND json_extract(i.external_ids, '$.' || r.provider) = r.provider_id
                 WHERE r.kind = 'show' AND r.status = 'accepted')
         SELECT f.user_id, c.show, t.title, t.genres, c.n, c.codes FROM counted c JOIN fans f ON f.show = c.show
           JOIN items t ON t.id = c.show ORDER BY f.user_id, t.sort_title",
        played_show = show_of("pe"),
    );
    let rows: Vec<(i64, i64, String, String, i64, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql))
            .bind(library)
            .bind(after)
            .bind(upto)
            .fetch_all(&state.db)
            .await?;
    // The public twin for the server's channels: every show with new episodes, followed or not.
    let shows: Vec<NewShow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "WITH {new}
         SELECT n.show, t.title, t.genres, count(*), {CODES} FROM new n JOIN items t ON t.id = n.show
         GROUP BY n.show ORDER BY t.sort_title"
    )))
    .bind(library)
    .bind(after)
    .bind(upto)
    .fetch_all(&state.db)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO announced_titles (library_id, key, at)
         SELECT ?1, {EPISODE_KEY}, {NOW} FROM {EPISODES}
         WHERE e.library_id = ?1 AND e.kind = 'episode' AND e.id > ?2 AND e.id <= ?3
         ON CONFLICT DO UPDATE SET at = excluded.at"
    )))
    .bind(library)
    .bind(after)
    .bind(upto)
    .execute(&state.db)
    .await?;
    let total: i64 = shows.iter().map(|s| s.3).sum();
    let title = |(show, title, genres, n, codes): NewShow| NewTitle {
        id: show,
        library,
        name: title.clone(),
        title,
        of: None,
        codes,
        part: Part::Episodes,
        genres: serde_json::from_str(&genres).unwrap_or_default(),
        episodes: n,
    };
    let one_show = |audience: Audience, show: NewTitle| {
        let id = show.id;
        let mut told = listing(
            "episode.new",
            audience,
            library,
            vec![show],
            Heading::Episodes,
        );
        told.link = Some(format!("/items/{id}"));
        told.item = Some(id);
        told
    };
    if total > EPISODES_ONE_BY_ONE {
        let all = shows.into_iter().map(title).collect();
        send(
            state,
            listing(
                "episode.new",
                Audience::Server,
                library,
                all,
                Heading::Episodes,
            ),
        )
        .await;
        let mut per_person: BTreeMap<i64, Vec<NewTitle>> = BTreeMap::new();
        for (user, show, name, genres, n, code) in rows {
            per_person
                .entry(user)
                .or_default()
                .push(title((show, name, genres, n, code)));
        }
        for (user, shows) in per_person {
            send(
                state,
                listing(
                    "episode.new",
                    Audience::Users(vec![user]),
                    library,
                    shows,
                    Heading::Episodes,
                ),
            )
            .await;
        }
        return Ok(());
    }
    for show in shows {
        send(state, one_show(Audience::Server, title(show))).await;
    }
    for (user, show, name, genres, n, code) in rows {
        send(
            state,
            one_show(
                Audience::Users(vec![user]),
                title((show, name, genres, n, code)),
            ),
        )
        .await;
    }
    Ok(())
}

/// Whether `latest` (`v1.2.3` or `1.2.3`) is newer than `current`.
pub fn newer(latest: &str, current: &str) -> bool {
    let parts = |v: &str| -> Vec<u64> {
        v.trim()
            .trim_start_matches('v')
            .split(['.', '-', '+'])
            .map_while(|p| p.parse().ok())
            .take(3)
            .collect()
    };
    let (latest, current) = (parts(latest), parts(current));
    !latest.is_empty() && latest > current
}

/// Free space under 5% of the volume.
pub fn low(total: u64, available: u64) -> bool {
    total > 0 && available.saturating_mul(20) < total
}

async fn setting(state: &AppState, key: &str) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
        .bind(key)
        .fetch_optional(&state.db)
        .await
}

async fn set_setting(state: &AppState, key: &str, value: &str) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
        .bind(key)
        .bind(value)
        .execute(&state.db)
        .await
        .map(|_| ())
}

const LOW_SPACE_DAY: &str = "notify_low_space_day";
const UPDATE_TOLD: &str = "notify_update_told";

/// Free space on library folders (once a day at most) and a newer Lithium (once per version).
pub async fn daily(state: &AppState) {
    logged("free space", low_space(state).await);
    logged("updates", update(state).await);
}

async fn low_space(state: &AppState) -> sqlx::Result<()> {
    let today: String = sqlx::query_scalar("SELECT date('now')")
        .fetch_one(&state.db)
        .await?;
    if setting(state, LOW_SPACE_DAY).await?.as_deref() == Some(today.as_str()) {
        return Ok(());
    }
    let folders: Vec<String> =
        sqlx::query_scalar("SELECT DISTINCT path FROM library_folders ORDER BY path")
            .fetch_all(&state.db)
            .await?;
    let mut full = Vec::new();
    for folder in folders {
        if let Ok((total, available)) = state.shares.space(&folder).await
            && low(total, available)
        {
            full.push(folder);
        }
    }
    if !full.is_empty() {
        set_setting(state, LOW_SPACE_DAY, &today).await?;
        problem(
            state,
            "Storage almost full",
            format!("Under 5% free: {}", listed(&full)),
        )
        .await;
    }
    Ok(())
}

async fn update(state: &AppState) -> sqlx::Result<()> {
    let Ok(response) = state
        .notify
        .http
        .get(&state.notify.update_feed)
        .send()
        .await
    else {
        return Ok(());
    };
    let Ok(feed) = response.json::<Value>().await else {
        return Ok(());
    };
    let Some(latest) = feed["version"].as_str() else {
        return Ok(());
    };
    let current = env!("CARGO_PKG_VERSION");
    if !newer(latest, current) || setting(state, UPDATE_TOLD).await?.as_deref() == Some(latest) {
        return Ok(());
    }
    set_setting(state, UPDATE_TOLD, latest).await?;
    let version = latest.trim_start_matches('v');
    send(
        state,
        notice(
            "update.available",
            Audience::Admins,
            "Update available",
            format!("Lithium {version} is out; this server runs {current}"),
        ),
    )
    .await;
    Ok(())
}

/// Listens to the event bus (each event handled on its own, so a slow one doesn't make the
/// listener fall behind), tells waiting new titles every minute, and runs the daily checks (the
/// first a minute after start).
pub fn spawn(state: AppState) {
    let mut events = state.events.subscribe();
    let listener = state.clone();
    tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(message) => {
                    if let Ok(event) = serde_json::from_str::<Value>(&message) {
                        let state = listener.clone();
                        tokio::spawn(async move { on_event(&state, &event).await });
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(missed)) => {
                    tracing::warn!(missed, "notifications fell behind the server's events");
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            }
        }
    });
    let flusher = state.clone();
    tokio::spawn(async move {
        let mut every = tokio::time::interval(
            flusher
                .notify
                .quiet
                .clamp(Duration::from_secs(1), Duration::from_secs(60)),
        );
        loop {
            every.tick().await;
            logged("new titles", flush_new(&flusher).await);
            logged("downloads", flush_downloads(&flusher).await);
        }
    });
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        // Every 6 hours: each check keeps its own once-a-day or once-per-version mark.
        let mut every = tokio::time::interval(Duration::from_secs(6 * 3600));
        loop {
            every.tick().await;
            daily(&state).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions() {
        assert!(newer("v0.3.0", "0.2.9"));
        assert!(newer("1.0.0", "0.9.12"));
        assert!(newer("0.2.10", "0.2.9"));
        assert!(!newer("0.2.0", "0.2.0"));
        assert!(!newer("v0.1.9", "0.2.0"));
        assert!(!newer("garbage", "0.2.0"));
    }

    #[test]
    fn space() {
        assert!(low(1000, 49));
        assert!(!low(1000, 50));
        assert!(!low(0, 0));
    }

    #[test]
    fn downloads_name_their_episodes() {
        let e = |season, episode, name: Option<&str>| (season, episode, name.map(String::from));
        assert_eq!(downloaded_line("Dune", &[e(None, None, None)]), "Dune");
        assert_eq!(
            downloaded_line("The Wire", &[e(Some(1), Some(2), Some("The Detail"))]),
            "The Wire, S1 E2: The Detail"
        );
        assert_eq!(
            downloaded_line("The Wire", &[e(Some(1), Some(2), None)]),
            "The Wire, S1 E2"
        );
        let many = [
            e(Some(1), Some(3), None),
            e(Some(1), Some(1), Some("The Target")),
            e(Some(1), Some(2), None),
            e(Some(1), Some(5), None),
            e(Some(2), None, None),
            e(Some(2), Some(4), None),
        ];
        assert_eq!(
            downloaded_line("The Wire", &many),
            "The Wire, S1 E1–E3, E5, Season 2"
        );
    }

    #[test]
    fn lists() {
        let names: Vec<String> = ["A", "B", "C", "D", "E"].map(String::from).to_vec();
        assert_eq!(listed(&names[..2]), "A, B");
        assert_eq!(listed(&names), "A, B, C and 2 more");
    }
}
