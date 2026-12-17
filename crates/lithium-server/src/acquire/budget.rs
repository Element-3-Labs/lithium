//! How often the server searches each indexer on its own: a budget of searches per rolling hour,
//! and a rest after failures, rate limits and challenges. The wanted list's searches skip a resting
//! indexer; a person's search for one title always goes through. All count toward the budget.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const HOUR: Duration = Duration::from_secs(3600);
/// First rest after a failure; it doubles with each further failure, up to [`MAX_BACKOFF`].
const FIRST_BACKOFF: Duration = Duration::from_secs(60);
const MAX_BACKOFF: Duration = Duration::from_secs(6 * 3600);
/// Rest after a rate limit (`429`) or a challenge that couldn't be passed.
const BUSY_REST: Duration = HOUR;

/// Who asked for a search.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Origin {
    /// The server on its own (availability checks): within the budget, never while resting.
    Background,
    /// The wanted list's searches (an entry added, Search all missing): never while resting, but
    /// not held to the budget, which a long list would wait hours for.
    Automatic,
    /// A person searching for one title (Search now, the releases list, playing a title): always.
    Direct,
}

/// How a search went, for the indexer's rest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Ok,
    Failed,
    /// Rate limited or stopped by a challenge; rest at least this long.
    Busy(Option<Duration>),
}

/// An indexer that answered `429`; `retry_after` is its `Retry-After` in seconds.
#[derive(Debug)]
pub struct RateLimited {
    pub retry_after: Option<u64>,
}

impl std::fmt::Display for RateLimited {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "the indexer is limiting requests (429)")
    }
}

impl std::error::Error for RateLimited {}

/// A site whose anti-bot check couldn't be passed.
#[derive(Debug)]
pub struct Challenged(pub &'static str);

impl std::fmt::Display for Challenged {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for Challenged {}

/// The outcome of a search that ended with `error`.
pub fn outcome_of(error: &anyhow::Error) -> Outcome {
    if let Some(limited) = error.downcast_ref::<RateLimited>() {
        return Outcome::Busy(limited.retry_after.map(Duration::from_secs));
    }
    if error.downcast_ref::<Challenged>().is_some() {
        return Outcome::Busy(None);
    }
    Outcome::Failed
}

#[derive(Default)]
struct Indexer {
    /// Searches of the last hour, oldest first.
    searches: VecDeque<Instant>,
    rest_until: Option<Instant>,
    failures: u32,
}

impl Indexer {
    fn forget_old(&mut self, now: Instant) {
        while self
            .searches
            .front()
            .is_some_and(|t| now.duration_since(*t) >= HOUR)
        {
            self.searches.pop_front();
        }
    }

    /// When a background search may run again: now (`None`), or after the rest or the budget.
    fn resumes(&mut self, per_hour: i64, now: Instant) -> Option<Instant> {
        self.forget_old(now);
        let budget = (self.searches.len() as i64 >= per_hour.max(1))
            .then(|| self.searches.front().map(|t| *t + HOUR))
            .flatten();
        let rest = self.rest_until.filter(|t| *t > now);
        match (budget, rest) {
            (Some(a), Some(b)) => Some(a.max(b)),
            (a, b) => a.or(b),
        }
    }
}

/// Every indexer's budget and rest. Kept in memory: after a restart every budget starts full.
// shortcut: not persisted, so restarts reset budgets; storing each indexer's recent searches and
// rest in the database would keep a restart loop within the budget.
#[derive(Default)]
pub struct Budgets {
    indexers: Mutex<HashMap<i64, Indexer>>,
}

impl Budgets {
    /// Whether indexer `id` may be searched now, counting the search when it may.
    pub fn admit(&self, id: i64, per_hour: i64, origin: Origin) -> bool {
        self.admit_at(id, per_hour, origin, Instant::now())
    }

    fn admit_at(&self, id: i64, per_hour: i64, origin: Origin, now: Instant) -> bool {
        let mut indexers = self.indexers.lock().expect("budgets lock");
        let indexer = indexers.entry(id).or_default();
        let blocked = match origin {
            Origin::Background => indexer.resumes(per_hour, now).is_some(),
            Origin::Automatic => indexer.rest_until.is_some_and(|t| t > now),
            Origin::Direct => false,
        };
        if blocked {
            return false;
        }
        indexer.searches.push_back(now);
        true
    }

    /// Records how a search of indexer `id` went; a rate limit or challenge gives the rest it set,
    /// for keeping across a restart.
    pub fn record(&self, id: i64, outcome: Outcome) -> Option<Duration> {
        self.record_at(id, outcome, Instant::now())
    }

    /// Indexer `id` rests for `rest` from now (one kept from before a restart).
    pub fn rest(&self, id: i64, rest: Duration) {
        let mut indexers = self.indexers.lock().expect("budgets lock");
        indexers.entry(id).or_default().rest_until = Some(Instant::now() + rest);
    }

    fn record_at(&self, id: i64, outcome: Outcome, now: Instant) -> Option<Duration> {
        let mut indexers = self.indexers.lock().expect("budgets lock");
        let indexer = indexers.entry(id).or_default();
        match outcome {
            Outcome::Ok => {
                indexer.failures = 0;
                indexer.rest_until = None;
                None
            }
            Outcome::Failed => {
                let rest = FIRST_BACKOFF
                    .saturating_mul(1 << indexer.failures.min(16))
                    .min(MAX_BACKOFF);
                indexer.failures += 1;
                indexer.rest_until = Some(now + rest);
                None
            }
            Outcome::Busy(retry_after) => {
                let rest = retry_after.map_or(BUSY_REST, |r| r.max(BUSY_REST));
                indexer.rest_until = Some(now + rest);
                Some(rest)
            }
        }
    }

    /// Starts indexer `id` afresh: a new or removed indexer (ids are reused), or new address or
    /// credentials.
    pub fn forget(&self, id: i64) {
        self.indexers.lock().expect("budgets lock").remove(&id);
    }

    /// Seconds until background searches of indexer `id` resume; `None` when they may run now.
    pub fn resumes_in(&self, id: i64, per_hour: i64) -> Option<u64> {
        let now = Instant::now();
        let mut indexers = self.indexers.lock().expect("budgets lock");
        let at = indexers.get_mut(&id)?.resumes(per_hour, now)?;
        Some(at.duration_since(now).as_secs().max(1))
    }
}

/// Rests kept from before a restart (`indexers.rests_until`) apply again.
pub async fn restore(state: &crate::AppState) -> anyhow::Result<()> {
    let rests: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, unixepoch(rests_until) - unixepoch('now') FROM indexers
         WHERE rests_until > strftime('%Y-%m-%dT%H:%M:%SZ', 'now')",
    )
    .fetch_all(&state.db)
    .await?;
    for (id, seconds) in rests {
        state
            .budgets
            .rest(id, Duration::from_secs(seconds.max(1) as u64));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn background_searches_stay_within_the_hour_budget() {
        let budgets = Budgets::default();
        let start = Instant::now();
        assert!(budgets.admit_at(1, 2, Origin::Background, start));
        assert!(budgets.admit_at(1, 2, Origin::Background, start + Duration::from_secs(60)));
        assert!(!budgets.admit_at(1, 2, Origin::Background, start + Duration::from_secs(120)));
        // A person's search goes through, and counts.
        assert!(budgets.admit_at(1, 2, Origin::Direct, start + Duration::from_secs(120)));
        // An hour after the first search one slot frees; the person's search still fills it.
        assert!(!budgets.admit_at(1, 2, Origin::Background, start + HOUR));
        assert!(budgets.admit_at(
            1,
            2,
            Origin::Background,
            start + HOUR + Duration::from_secs(61)
        ));
        // Other indexers have their own budget.
        assert!(budgets.admit_at(2, 2, Origin::Background, start));
    }

    #[test]
    fn failures_back_off_and_a_success_resets() {
        let budgets = Budgets::default();
        let start = Instant::now();
        budgets.record_at(1, Outcome::Failed, start);
        assert!(!budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(59)));
        assert!(budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(60)));
        budgets.record_at(1, Outcome::Failed, start + Duration::from_secs(60));
        // Doubled: two minutes.
        assert!(!budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(179)));
        assert!(budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(180)));
        budgets.record_at(1, Outcome::Ok, start + Duration::from_secs(180));
        assert!(budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(181)));
        // Capped at 6 hours.
        for _ in 0..30 {
            budgets.record_at(3, Outcome::Failed, start);
        }
        assert!(budgets.admit_at(3, 60, Origin::Background, start + MAX_BACKOFF));
    }

    #[test]
    fn rate_limits_rest_an_hour_or_the_retry_after() {
        let budgets = Budgets::default();
        let start = Instant::now();
        budgets.record_at(1, Outcome::Busy(Some(Duration::from_secs(7200))), start);
        assert!(!budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(7199)));
        assert!(budgets.admit_at(1, 60, Origin::Background, start + Duration::from_secs(7200)));
        budgets.record_at(2, Outcome::Busy(Some(Duration::from_secs(5))), start);
        assert!(!budgets.admit_at(2, 60, Origin::Background, start + Duration::from_secs(3599)));
        assert!(budgets.admit_at(2, 60, Origin::Direct, start + Duration::from_secs(10)));
    }

    #[test]
    fn the_wanted_list_skips_a_resting_indexer_but_not_a_spent_budget() {
        let budgets = Budgets::default();
        let start = Instant::now();
        // Past the budget: the wanted list still searches.
        for n in 0..3 {
            assert!(budgets.admit_at(1, 2, Origin::Automatic, start + Duration::from_secs(n)));
        }
        assert!(!budgets.admit_at(1, 2, Origin::Background, start + Duration::from_secs(3)));
        // Resting after a 429: it doesn't, a person does.
        let rest = budgets.record_at(1, Outcome::Busy(None), start + Duration::from_secs(4));
        assert_eq!(rest, Some(BUSY_REST));
        assert!(!budgets.admit_at(1, 2, Origin::Automatic, start + Duration::from_secs(5)));
        assert!(budgets.admit_at(1, 2, Origin::Direct, start + Duration::from_secs(5)));
        assert!(budgets.admit_at(
            1,
            2,
            Origin::Automatic,
            start + BUSY_REST + Duration::from_secs(4)
        ));
        // Only rate limits and challenges give a rest to keep.
        assert_eq!(budgets.record_at(2, Outcome::Failed, start), None);
        assert_eq!(budgets.record_at(2, Outcome::Ok, start), None);
        // A rest kept from before a restart applies.
        budgets.rest(3, Duration::from_secs(600));
        assert!(!budgets.admit(3, 60, Origin::Automatic));
        assert!(budgets.admit(3, 60, Origin::Direct));
    }

    #[test]
    fn a_forgotten_indexer_starts_afresh() {
        let budgets = Budgets::default();
        let start = Instant::now();
        budgets.record_at(1, Outcome::Failed, start);
        assert!(!budgets.admit_at(1, 60, Origin::Background, start));
        budgets.forget(1);
        assert!(budgets.admit_at(1, 60, Origin::Background, start));
    }

    #[test]
    fn errors_tell_rate_limits_and_challenges_apart() {
        let limited = anyhow::Error::new(RateLimited {
            retry_after: Some(30),
        });
        assert_eq!(
            outcome_of(&limited),
            Outcome::Busy(Some(Duration::from_secs(30)))
        );
        let challenged = anyhow::Error::new(Challenged("blocked")).context("the indexer failed");
        assert_eq!(outcome_of(&challenged), Outcome::Busy(None));
        assert_eq!(outcome_of(&anyhow::anyhow!("timeout")), Outcome::Failed);
    }
}
