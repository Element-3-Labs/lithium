//! Letterboxd has no public write API. A member's diary is read from their RSS feed; their
//! export (the zip from letterboxd.com/settings/data, or one of its CSV files) is imported; and
//! the films watched here are exported in Letterboxd's import format.

use std::io::{Cursor, Read};

use anyhow::{Context, Result, bail};

use super::{Ids, Ref, Remote, iso};
use crate::AppState;
use crate::metadata::Http;

/// Letterboxd member names: letters, digits and underscores.
pub fn valid_name(name: &str) -> bool {
    (2..=40).contains(&name.len()) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

async fn feed(http: &Http, name: &str) -> Result<Option<String>> {
    let base = http.urls.letterboxd.trim_end_matches('/');
    let response = http
        .client
        .get(format!("{base}/{name}/rss/"))
        .send()
        .await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !response.status().is_success() {
        bail!("Letterboxd answered {}", response.status());
    }
    Ok(Some(response.text().await?))
}

/// Whether `name` is a Letterboxd member (their feed exists).
pub async fn exists(http: &Http, name: &str) -> Result<bool> {
    Ok(feed(http, name).await?.is_some())
}

/// The member's recent diary: films watched (with the date) and the rating given then.
pub async fn diary(http: &Http, name: &str) -> Result<Remote> {
    let xml = feed(http, name)
        .await?
        .context("no such Letterboxd member anymore")?;
    Ok(parse_feed(&xml))
}

fn parse_feed(xml: &str) -> Remote {
    let mut remote = Remote::default();
    for chunk in xml.split("<item>").skip(1) {
        let Some(end) = chunk.find("</item>") else {
            continue;
        };
        let leaves = crate::dlna::leaves(&format!("<item>{}</item>", &chunk[..end]));
        let get = |name: &str| {
            leaves
                .iter()
                .find(|(path, _)| path.rsplit('/').next() == Some(name))
                .map(|(_, text)| text.as_str())
        };
        // Lists and reviews without a watched date aren't diary entries.
        let Some(at) = get("watchedDate").and_then(iso) else {
            continue;
        };
        let ids = Ids {
            tmdb: get("movieId").map(str::to_owned),
            title: get("filmTitle").map(str::to_owned),
            year: get("filmYear").and_then(|y| y.parse().ok()),
            ..Ids::default()
        };
        if let Some(rating) = get("memberRating").and_then(|r| r.parse::<f64>().ok()) {
            remote
                .ratings
                .push((Ref::Movie(ids.clone()), rating * 2.0, Some(at.clone())));
        }
        remote.watched.push((Ref::Movie(ids), Some(at)));
    }
    remote
}

/// Rows of a CSV file (RFC 4180: quoted fields may hold commas, quotes and line breaks).
fn csv(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let (mut row, mut field) = (Vec::new(), String::new());
    let (mut quoted, mut chars) = (
        false,
        text.trim_start_matches('\u{feff}').chars().peekable(),
    );
    while let Some(c) = chars.next() {
        match (quoted, c) {
            (true, '"') if chars.peek() == Some(&'"') => {
                chars.next();
                field.push('"');
            }
            (true, '"') => quoted = false,
            (true, c) => field.push(c),
            (false, '"') => quoted = true,
            (false, ',') => row.push(std::mem::take(&mut field)),
            (false, '\r') => {}
            (false, '\n') => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            (false, c) => field.push(c),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

fn cell(row: &[String], i: Option<usize>) -> Option<&str> {
    i.and_then(|i| row.get(i))
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
}

/// What one of Letterboxd's CSV files says: `kind` is its name (`watched`, `diary`, `ratings`
/// or `watchlist`; anything else is read by its columns).
fn read_csv(kind: &str, text: &str, into: &mut Remote) -> usize {
    let rows = csv(text);
    let Some((header, rows)) = rows.split_first() else {
        return 0;
    };
    let col = |name: &str| header.iter().position(|h| h.trim() == name);
    let (Some(name), year) = (col("Name"), col("Year")) else {
        return 0;
    };
    let (date, watched_date, rating) = (col("Date"), col("Watched Date"), col("Rating"));
    let kind = match kind {
        "watched" | "diary" | "ratings" | "watchlist" => kind,
        _ if watched_date.is_some() => "diary",
        _ if rating.is_some() => "ratings",
        _ => "watched",
    };
    let mut count = 0;
    for row in rows {
        let Some(title) = cell(row, Some(name)) else {
            continue;
        };
        let r = Ref::Movie(Ids {
            title: Some(title.to_owned()),
            year: cell(row, year).and_then(|y| y.parse().ok()),
            ..Ids::default()
        });
        let at = cell(row, if kind == "diary" { watched_date } else { date }).and_then(iso);
        let stars = cell(row, rating).and_then(|r| r.parse::<f64>().ok());
        count += 1;
        match kind {
            "watchlist" => into.watchlist.push((r, at)),
            "ratings" => {
                if let Some(stars) = stars {
                    into.ratings.push((r, stars * 2.0, at));
                }
            }
            _ => {
                if let Some(stars) = stars {
                    into.ratings.push((r.clone(), stars * 2.0, at.clone()));
                }
                into.watched.push((r, at));
            }
        }
    }
    count
}

/// A Letterboxd export: its zip, or one CSV file of it (`watchlist`: a watchlist.csv).
pub fn read_export(bytes: &[u8], watchlist: bool) -> Result<(Remote, usize)> {
    let mut remote = Remote::default();
    if !bytes.starts_with(b"PK\x03\x04") {
        let text = std::str::from_utf8(bytes).context("not a CSV file or a zip")?;
        let rows = read_csv(if watchlist { "watchlist" } else { "" }, text, &mut remote);
        if rows == 0 {
            bail!("no films in this file: it needs Letterboxd's Name and Year columns");
        }
        return Ok((remote, rows));
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).context("not a Letterboxd export")?;
    let mut rows = 0;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i)?;
        let path = file.name().map(|n| n.into_owned()).unwrap_or_default();
        // Its deleted and orphaned entries stay out.
        let Some(kind) = path.strip_suffix(".csv").filter(|p| !p.contains('/')) else {
            continue;
        };
        if !["watched", "diary", "ratings", "watchlist"].contains(&kind) {
            continue;
        }
        let mut text = String::new();
        file.read_to_string(&mut text)
            .with_context(|| format!("{path} can't be read"))?;
        rows += read_csv(kind, &text, &mut remote);
    }
    if rows == 0 {
        bail!("no watched films, diary, ratings or watchlist in this file");
    }
    Ok((remote, rows))
}

fn quoted(field: &str) -> String {
    if field.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_owned()
    }
}

#[derive(sqlx::FromRow)]
struct Watched {
    title: String,
    year: Option<i64>,
    tmdb: Option<String>,
    imdb: Option<String>,
    date: Option<String>,
    rating: Option<f64>,
}

/// `user`'s watched films as Letterboxd imports them (letterboxd.com/import).
pub async fn export(state: &AppState, user: i64) -> Result<String> {
    let rows: Vec<Watched> = sqlx::query_as(
        "SELECT i.title, i.year, CAST(json_extract(i.external_ids, '$.tmdb') AS TEXT) AS tmdb,
                json_extract(i.external_ids, '$.imdb') AS imdb, substr(s.last_played_at, 1, 10) AS date, r.rating
             FROM user_item_state s JOIN items i ON i.id = s.item_id
             LEFT JOIN user_ratings r ON r.user_id = s.user_id AND r.item_id = i.id
             WHERE s.user_id = ? AND s.watched = 1 AND i.kind = 'movie'
             ORDER BY s.last_played_at, i.title",
    )
    .bind(user)
    .fetch_all(&state.db)
    .await?;
    let mut out = String::from("Title,Year,tmdbID,imdbID,WatchedDate,Rating10\n");
    for Watched {
        title,
        year,
        tmdb,
        imdb,
        date,
        rating,
    } in rows
    {
        let rating = rating.map(|r| r.round().clamp(1.0, 10.0) as i64);
        let fields = [
            quoted(&title),
            year.map(|y| y.to_string()).unwrap_or_default(),
            tmdb.unwrap_or_default(),
            imdb.map(|i| quoted(&i)).unwrap_or_default(),
            date.unwrap_or_default(),
            rating.map(|r| r.to_string()).unwrap_or_default(),
        ];
        out.push_str(&fields.join(","));
        out.push('\n');
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_fields_may_be_quoted() {
        let rows = csv(
            "\u{feff}Date,Name,Year\r\n2024-01-02,\"Crouching Tiger, Hidden Dragon\",2000\n2024-01-03,\"Say \"\"Hi\"\"\",2001",
        );
        assert_eq!(rows[1][1], "Crouching Tiger, Hidden Dragon");
        assert_eq!(rows[2], ["2024-01-03", "Say \"Hi\"", "2001"]);
        assert_eq!(quoted("a, \"b\""), "\"a, \"\"b\"\"\"");
    }

    #[test]
    fn a_diary_gives_watched_films_and_ratings() {
        let mut remote = Remote::default();
        let text = "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-02-01,Heat,1995,https://boxd.it/x,4.5,,,2024-01-31\n";
        assert_eq!(read_csv("", text, &mut remote), 1);
        let heat = Ref::Movie(Ids {
            title: Some("Heat".into()),
            year: Some(1995),
            ..Ids::default()
        });
        assert_eq!(
            remote.watched,
            [(heat.clone(), Some("2024-01-31T12:00:00Z".into()))]
        );
        assert_eq!(
            remote.ratings,
            [(heat, 9.0, Some("2024-01-31T12:00:00Z".into()))]
        );
    }

    #[test]
    fn the_feed_keeps_diary_entries_only() {
        let xml = r#"<rss><channel>
            <item><title>Heat, 1995 - ★★★★½</title><letterboxd:watchedDate>2024-01-31</letterboxd:watchedDate>
              <letterboxd:filmTitle>Heat</letterboxd:filmTitle><letterboxd:filmYear>1995</letterboxd:filmYear>
              <letterboxd:memberRating>4.5</letterboxd:memberRating><tmdb:movieId>949</tmdb:movieId></item>
            <item><title>A list</title><link>https://letterboxd.com/x/list/y/</link></item>
        </channel></rss>"#;
        let remote = parse_feed(xml);
        assert_eq!(remote.watched.len(), 1);
        let Ref::Movie(ids) = &remote.watched[0].0 else {
            panic!()
        };
        assert_eq!((ids.tmdb.as_deref(), ids.year), (Some("949"), Some(1995)));
        assert_eq!(remote.ratings[0].1, 9.0);
    }
}
