//! Content ratings (certifications) and the minimum age they stand for.

/// Minimum age for a certification, or `None` when unknown or explicitly unrated.
/// Covers US film and TV, UK, and numeric systems (DE `FSK 12`, FR `12`, AU `MA15+`, …).
pub fn min_age(rating: &str) -> Option<i64> {
    let rating = rating.trim().to_ascii_uppercase();
    let known = match rating.as_str() {
        "" | "NR" | "UNRATED" | "NOT RATED" => return None,
        "G" | "TV-Y" | "TV-G" | "U" | "UC" | "TP" | "TOUS PUBLICS" | "AL" | "L" | "ALL" | "E" => 0,
        "TV-Y7" | "TV-Y7-FV" => 7,
        "PG" | "TV-PG" => 8,
        "12A" => 12,
        "PG-13" => 13,
        "TV-14" => 14,
        "R" | "TV-MA" => 17,
        "NC-17" | "R18" | "X" => 18,
        _ => {
            let digits: String = rating.chars().filter(char::is_ascii_digit).collect();
            return digits.parse().ok().filter(|age| (0..=21).contains(age));
        }
    };
    Some(known)
}

/// The rating to show and its age, from (country, rating) pairs: the preferred region first,
/// then the US, then any country whose rating is known.
pub fn pick<'a>(ratings: &'a [(String, String)], region: &str) -> Option<(&'a str, i64)> {
    let known = |(country, rating): &'a (String, String), wanted: Option<&str>| {
        if wanted.is_some_and(|w| !country.eq_ignore_ascii_case(w)) {
            return None;
        }
        min_age(rating).map(|age| (rating.trim(), age))
    };
    ratings
        .iter()
        .find_map(|r| known(r, Some(region)))
        .or_else(|| ratings.iter().find_map(|r| known(r, Some("US"))))
        .or_else(|| ratings.iter().find_map(|r| known(r, None)))
}

/// The region of a metadata language: `fr-FR` → `FR`; `US` when there is none.
pub fn region(language: &str) -> &str {
    language.split_once('-').map_or("US", |(_, region)| region)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn certifications_map_to_ages() {
        for (rating, age) in [
            ("G", Some(0)),
            ("PG", Some(8)),
            ("PG-13", Some(13)),
            ("R", Some(17)),
            ("NC-17", Some(18)),
            ("TV-Y", Some(0)),
            ("TV-Y7", Some(7)),
            ("TV-PG", Some(8)),
            ("TV-14", Some(14)),
            ("TV-MA", Some(17)),
            ("U", Some(0)),
            ("12A", Some(12)),
            ("15", Some(15)),
            ("18", Some(18)),
            ("FSK 12", Some(12)),
            ("ab 6", Some(6)),
            ("-12", Some(12)),
            ("16+", Some(16)),
            ("MA15+", Some(15)),
            ("tp", Some(0)),
            ("NR", None),
            ("", None),
            ("M", None),
            ("99", None),
        ] {
            assert_eq!(min_age(rating), age, "{rating}");
        }
    }

    #[test]
    fn region_then_us_then_any() {
        let r = |pairs: &[(&str, &str)]| -> Vec<(String, String)> {
            pairs
                .iter()
                .map(|(c, r)| (c.to_string(), r.to_string()))
                .collect()
        };
        let ratings = r(&[("DE", "16"), ("US", "R"), ("FR", "12")]);
        assert_eq!(pick(&ratings, "FR"), Some(("12", 12)));
        assert_eq!(pick(&ratings, "GB"), Some(("R", 17)));
        assert_eq!(
            pick(&r(&[("US", ""), ("DE", "FSK 6")]), "US"),
            Some(("FSK 6", 6))
        );
        assert_eq!(pick(&r(&[("US", "NR")]), "US"), None);
        assert_eq!(region("fr-FR"), "FR");
        assert_eq!(region("en"), "US");
    }
}
