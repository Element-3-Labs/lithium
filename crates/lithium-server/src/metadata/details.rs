//! Details beyond the match: runtime, tagline, studios, scores, ratings, cast and crew.

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Actors kept per title, in billing order.
pub const MAX_ACTORS: usize = 30;

/// A score from one source, e.g. TMDB 7.8 / 10 or Rotten Tomatoes 88 / 100.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Score {
    /// `tmdb`, `tvmaze`, `imdb`, `rotten_tomatoes` or `metacritic`.
    pub source: String,
    pub value: f64,
    /// Top of the scale: 10 or 100.
    pub max: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub votes: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum CreditRole {
    Actor,
    Director,
    Writer,
    Creator,
}

/// A person's ids at providers; any of them identifies the person.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PersonIds {
    pub tmdb: Option<String>,
    pub tvmaze: Option<String>,
    pub tvdb: Option<String>,
    pub imdb: Option<String>,
}

impl PersonIds {
    fn fill_from(&mut self, other: &PersonIds) {
        self.tmdb = self.tmdb.take().or_else(|| other.tmdb.clone());
        self.tvmaze = self.tvmaze.take().or_else(|| other.tvmaze.clone());
        self.tvdb = self.tvdb.take().or_else(|| other.tvdb.clone());
        self.imdb = self.imdb.take().or_else(|| other.imdb.clone());
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Credit {
    pub name: String,
    pub role: CreditRole,
    /// Character played (actors); empty otherwise.
    pub character: String,
    pub photo_url: Option<String>,
    pub ids: PersonIds,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Details {
    pub runtime: Option<i64>,
    pub tagline: Option<String>,
    pub studios: Vec<String>,
    pub scores: Vec<Score>,
    pub credits: Vec<Credit>,
    /// (country, certification) pairs, best source first.
    pub ratings: Vec<(String, String)>,
    /// The YouTube key of its trailer.
    pub trailer: Option<String>,
    /// The box set it belongs to on TMDB: its id and name.
    pub collection: Option<(String, String)>,
}

impl Details {
    /// Adds what `other`, a lower-priority source, knows and this one doesn't. Credits come
    /// from the first source that has any; later ones only add ids and photos (matched by name).
    pub fn merge(&mut self, other: Details) {
        self.runtime = self.runtime.or(other.runtime);
        self.tagline = self.tagline.take().or(other.tagline);
        self.trailer = self.trailer.take().or(other.trailer);
        self.collection = self.collection.take().or(other.collection);
        if self.studios.is_empty() {
            self.studios = other.studios;
        }
        for score in other.scores {
            if !self.scores.iter().any(|s| s.source == score.source) {
                self.scores.push(score);
            }
        }
        self.ratings.extend(other.ratings);
        if self.credits.is_empty() {
            self.credits = other.credits;
            return;
        }
        for extra in other.credits {
            for credit in self
                .credits
                .iter_mut()
                .filter(|c| c.name.eq_ignore_ascii_case(&extra.name))
            {
                credit.ids.fill_from(&extra.ids);
                if credit.photo_url.is_none() {
                    credit.photo_url = extra.photo_url.clone();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn credit(name: &str, photo: Option<&str>, ids: PersonIds) -> Credit {
        Credit {
            name: name.into(),
            role: CreditRole::Actor,
            character: String::new(),
            photo_url: photo.map(Into::into),
            ids,
        }
    }

    #[test]
    fn merge_keeps_the_first_source_and_fills_gaps() {
        let tmdb_ids = PersonIds {
            tmdb: Some("1".into()),
            ..PersonIds::default()
        };
        let maze_ids = PersonIds {
            tvmaze: Some("9".into()),
            ..PersonIds::default()
        };
        let mut first = Details {
            scores: vec![Score {
                source: "tmdb".into(),
                value: 8.0,
                max: 10.0,
                votes: None,
            }],
            credits: vec![credit("Bryan Cranston", None, tmdb_ids)],
            ..Details::default()
        };
        first.merge(Details {
            runtime: Some(47),
            studios: vec!["AMC".into()],
            scores: vec![
                Score {
                    source: "tmdb".into(),
                    value: 1.0,
                    max: 10.0,
                    votes: None,
                },
                Score {
                    source: "tvmaze".into(),
                    value: 9.2,
                    max: 10.0,
                    votes: None,
                },
            ],
            credits: vec![
                credit("bryan cranston", Some("p.jpg"), maze_ids),
                credit("Someone Else", None, PersonIds::default()),
            ],
            ..Details::default()
        });
        assert_eq!(first.runtime, Some(47));
        assert_eq!(first.studios, ["AMC"]);
        assert_eq!(
            first
                .scores
                .iter()
                .map(|s| (s.source.as_str(), s.value))
                .collect::<Vec<_>>(),
            [("tmdb", 8.0), ("tvmaze", 9.2)]
        );
        assert_eq!(first.credits.len(), 1, "credits come from the first source");
        assert_eq!(first.credits[0].photo_url.as_deref(), Some("p.jpg"));
        assert_eq!(first.credits[0].ids.tvmaze.as_deref(), Some("9"));
        assert_eq!(first.credits[0].ids.tmdb.as_deref(), Some("1"));

        let mut empty = Details::default();
        empty.merge(Details {
            credits: vec![credit("A", None, PersonIds::default())],
            ..Details::default()
        });
        assert_eq!(empty.credits.len(), 1);
    }
}
