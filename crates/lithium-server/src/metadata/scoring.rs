//! Picking a provider entry for an item: candidates are scored on title, year, popularity and
//! (for movies) runtime, and the pick keeps a confidence and the reasons that count against it.

use super::Matched;

/// What the item is known to be, from its files.
#[derive(Debug, Clone, Default)]
pub struct Wanted {
    pub title: String,
    pub year: Option<i64>,
    /// Minutes, from the file's real duration.
    pub runtime: Option<i64>,
}

/// How sure a pick is, and why it might be wrong.
#[derive(Debug, Clone, PartialEq)]
pub struct Verdict {
    /// Index of the pick in the candidates.
    pub pick: usize,
    /// 0–100.
    pub confidence: i64,
    /// Plain-language reasons against the pick (empty when it's clear).
    pub notes: Vec<String>,
    /// The runner-up when it is close or the pick is doubtful.
    pub alternative: Option<usize>,
}

impl Verdict {
    /// Worth a person's look: low confidence or anything against it.
    pub fn doubtful(&self) -> bool {
        self.confidence < 60 || !self.notes.is_empty()
    }
}

/// Lower case, accents and punctuation removed, "&" as "and", a leading article dropped.
pub fn normalize(title: &str) -> String {
    let folded: String = title
        .to_lowercase()
        .replace('&', " and ")
        .chars()
        .map(|c| match c {
            'à' | 'á' | 'â' | 'ä' | 'ã' | 'å' => 'a',
            'è' | 'é' | 'ê' | 'ë' => 'e',
            'ì' | 'í' | 'î' | 'ï' => 'i',
            'ò' | 'ó' | 'ô' | 'ö' | 'õ' => 'o',
            'ù' | 'ú' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    let words: Vec<&str> = folded.split_whitespace().collect();
    let words = match words.first() {
        Some(&("the" | "a" | "an" | "le" | "la" | "les")) if words.len() > 1 => &words[1..],
        _ => &words[..],
    };
    words.join(" ")
}

/// 0–1: 1 for the same letters, less for every edit needed (Levenshtein).
pub(crate) fn similarity(a: &str, b: &str) -> f64 {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let longest = a.len().max(b.len());
    if longest == 0 {
        return 1.0;
    }
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut previous = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let current = row[j + 1];
            row[j + 1] = (previous + usize::from(ca != cb))
                .min(row[j] + 1)
                .min(current + 1);
            previous = current;
        }
    }
    1.0 - row[b.len()] as f64 / longest as f64
}

/// Title points (0–50): exact 50; otherwise up to 45 by spelling closeness, at least 35 when one
/// contains the other ("Alien" in "Alien: Romulus").
fn title_points(wanted: &str, candidate: &Matched) -> f64 {
    let wanted = normalize(wanted);
    [Some(&candidate.title), candidate.original_title.as_ref()]
        .into_iter()
        .flatten()
        .map(|title| {
            let title = normalize(title);
            if title == wanted {
                50.0
            } else {
                let close = 45.0 * similarity(&wanted, &title);
                let contains = !wanted.is_empty()
                    && !title.is_empty()
                    && (title.contains(&wanted) || wanted.contains(&title));
                if contains { close.max(35.0) } else { close }
            }
        })
        .fold(0.0, f64::max)
}

/// Whether a candidate's title is close enough not to count against it.
pub fn title_fits(wanted: &str, candidate: &Matched) -> bool {
    title_points(wanted, candidate) >= 40.0
}

/// Scores every candidate (0–100, not capped) with the reasons against each.
fn score(wanted: &Wanted, candidates: &[Matched]) -> Vec<(f64, Vec<String>)> {
    let most_popular = candidates.iter().map(|c| c.popularity).fold(0.0, f64::max);
    candidates
        .iter()
        .map(|c| {
            let mut notes = Vec::new();
            let title = title_points(&wanted.title, c);
            if title < 40.0 {
                notes.push(format!(
                    "title differs: “{}” for “{}”",
                    c.title, wanted.title
                ));
            }
            let year = match (wanted.year, c.year) {
                (Some(w), Some(y)) if w == y => 20.0,
                (Some(w), Some(y)) if (w - y).abs() == 1 => 15.0,
                (Some(w), Some(y)) => {
                    notes.push(format!("year differs: file {w}, match {y}"));
                    0.0
                }
                _ => 8.0,
            };
            // Relative, on a log scale: the famous film beats an obscure namesake.
            let popularity = if most_popular > 0.0 {
                15.0 * (1.0 + c.popularity).ln() / (1.0 + most_popular).ln()
            } else {
                0.0
            };
            let runtime = match (wanted.runtime, c.runtime) {
                (Some(w), Some(r)) if r > 0 => {
                    let off = (w - r).abs() as f64 / r as f64;
                    if off <= 0.1 {
                        20.0
                    } else if off <= 0.25 {
                        8.0
                    } else {
                        notes.push(format!("runtime differs: file {w} min, match {r} min"));
                        -15.0
                    }
                }
                _ => 8.0,
            };
            (title + year + popularity + runtime, notes)
        })
        .collect()
}

/// Candidate indexes, best first (the provider's order breaks ties).
pub fn ranked(wanted: &Wanted, candidates: &[Matched]) -> Vec<usize> {
    let scores = score(wanted, candidates);
    let mut order: Vec<usize> = (0..candidates.len()).collect();
    order.sort_by(|&a, &b| scores[b].0.total_cmp(&scores[a].0).then(a.cmp(&b)));
    order
}

/// The best candidate and how sure it is; `None` without candidates.
pub fn pick(wanted: &Wanted, candidates: &[Matched]) -> Option<Verdict> {
    let scores = score(wanted, candidates);
    let order = ranked(wanted, candidates);
    let best = *order.first()?;
    Some(judge(candidates, &scores, best, order.get(1).copied()))
}

/// How sure the current match `current` (a provider id) is against the other candidates: kept
/// as the pick, but doubtful when another candidate clearly fits better.
pub fn assess(wanted: &Wanted, candidates: &[Matched], current: &str) -> Option<Verdict> {
    let scores = score(wanted, candidates);
    let index = candidates.iter().position(|c| c.provider_id == current)?;
    let best = (0..candidates.len())
        .filter(|&i| i != index)
        .max_by(|&a, &b| scores[a].0.total_cmp(&scores[b].0).then(b.cmp(&a)));
    let mut verdict = judge(candidates, &scores, index, best);
    if let Some(best) = best
        && scores[best].0 > scores[index].0 + 10.0
    {
        verdict
            .notes
            .push(format!("{} fits better", label(&candidates[best])));
        verdict.alternative = Some(best);
    }
    Some(verdict)
}

fn label(c: &Matched) -> String {
    match c.year {
        Some(y) => format!("{} ({y})", c.title),
        None => c.title.clone(),
    }
}

fn judge(
    candidates: &[Matched],
    scores: &[(f64, Vec<String>)],
    pick: usize,
    runner_up: Option<usize>,
) -> Verdict {
    let (points, notes) = &scores[pick];
    let mut notes = notes.clone();
    let margin = runner_up.map_or(f64::INFINITY, |r| points - scores[r].0);
    let mut confidence = points.min(100.0);
    if margin < 10.0 {
        confidence -= (10.0 - margin) * 3.0;
        if let Some(r) = runner_up {
            notes.push(format!("close alternative: {}", label(&candidates[r])));
        }
    }
    let confidence = confidence.round().clamp(0.0, 100.0) as i64;
    let doubtful = confidence < 60 || !notes.is_empty();
    Verdict {
        pick,
        confidence,
        alternative: if doubtful { runner_up } else { None },
        notes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_fit() {
        let album = |title: &str| Matched {
            title: title.into(),
            ..Matched::default()
        };
        assert!(title_fits("Discovery", &album("Discovery")));
        assert!(!title_fits("Discovery", &album("Random Access Memories")));
    }

    fn film(id: &str, title: &str, year: i64, popularity: f64, runtime: Option<i64>) -> Matched {
        Matched {
            provider_id: id.into(),
            title: title.into(),
            year: Some(year),
            popularity,
            runtime,
            ..Matched::default()
        }
    }

    #[test]
    fn titles_compare_without_case_accents_punctuation_or_articles() {
        assert_eq!(normalize("The Matrix"), "matrix");
        assert_eq!(
            normalize("Amélie: Le Fabuleux Destin!"),
            "amelie le fabuleux destin"
        );
        assert_eq!(normalize("Fast & Furious"), "fast and furious");
        assert_eq!(normalize("A"), "a");
        assert!(similarity("se7en", "seven") > 0.79);
    }

    #[test]
    fn the_seven_case_the_runtime_and_popularity_beat_the_files_year() {
        let candidates = [
            film("2020", "Seven", 2020, 2.0, Some(92)),
            film("807", "Se7en", 1995, 60.0, Some(127)),
        ];
        let wanted = Wanted {
            title: "SEVEN".into(),
            year: Some(2020),
            runtime: Some(127),
        };
        let verdict = pick(&wanted, &candidates).unwrap();
        assert_eq!(candidates[verdict.pick].title, "Se7en");
        assert!(verdict.doubtful());
        assert!(
            verdict
                .notes
                .iter()
                .any(|n| n == "year differs: file 2020, match 1995"),
            "{:?}",
            verdict.notes
        );
        // Judging the old match finds the better one.
        let old = assess(&wanted, &candidates, "2020").unwrap();
        assert!(old.doubtful());
        assert_eq!(old.alternative, Some(1));
        assert!(
            old.notes.iter().any(|n| n == "Se7en (1995) fits better"),
            "{:?}",
            old.notes
        );
    }

    #[test]
    fn an_obvious_match_is_confident() {
        let candidates = [
            film("603", "The Matrix", 1999, 80.0, Some(136)),
            film("604", "The Matrix Reloaded", 2003, 40.0, Some(138)),
        ];
        let wanted = Wanted {
            title: "The Matrix".into(),
            year: Some(1999),
            runtime: Some(136),
        };
        let verdict = pick(&wanted, &candidates).unwrap();
        assert_eq!(verdict.pick, 0);
        assert!(!verdict.doubtful(), "{verdict:?}");
        assert!(verdict.confidence >= 90);
        assert_eq!(verdict.alternative, None);
    }

    #[test]
    fn a_remake_is_told_apart_by_the_year_and_a_close_call_is_doubtful() {
        let candidates = [
            film("1", "Dune", 1984, 30.0, None),
            film("2", "Dune", 2021, 90.0, None),
        ];
        let wanted = Wanted {
            title: "Dune".into(),
            year: Some(1984),
            runtime: None,
        };
        assert_eq!(pick(&wanted, &candidates).unwrap().pick, 0);
        // Without a year, two films of the same name are a close call.
        let unsure = pick(
            &Wanted {
                year: None,
                ..wanted
            },
            &candidates,
        )
        .unwrap();
        assert!(unsure.doubtful());
        assert!(
            unsure
                .notes
                .iter()
                .any(|n| n.starts_with("close alternative"))
        );
    }

    #[test]
    fn nothing_to_pick_from() {
        assert_eq!(pick(&Wanted::default(), &[]), None);
        assert_eq!(
            assess(&Wanted::default(), &[film("1", "X", 2000, 1.0, None)], "9"),
            None
        );
    }
}
