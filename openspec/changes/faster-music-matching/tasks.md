# Tasks

## 1. Retries count against the rate limit

- [x] 1.1 Add `Http::json_limited(request, &RateLimit)` in `metadata/mod.rs`: it waits on the limiter before the first send and before each 503/429 retry. Make `musicbrainz::get` and the TVmaze getter use it. Verified by a unit test: a local server answers 503 (`Retry-After: 0`) twice, then 200, and the three requests arrive at least 1 s apart
- [x] 1.2 Run `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` and verify everything passes

## 2. Albums matched from their artist's albums

- [x] 2.1 Add `scoring::title_fits(wanted, candidate)` (title points ≥ 40) with a unit test: "Discovery" fits "Discovery", "Random Access Memories" does not
- [x] 2.2 In `candidates`, use a per-run `Mutex<HashMap<artist mbid, Vec<Matched>>>` filled by `musicbrainz::artist_albums`; keep the fitting ones, else fall back to `album_candidates`. Compare the genres from browse and search on one real album; add `inc=genres` to the browse if browse has fewer. Checked: neither returns genres (search only has tags, which are not read), so nothing to add
- [x] 2.3 Mock `/mb/release-group?artist=…` in `tests/metadata.rs`. Test: two albums of one matched artist are matched with one browse request and no `query=` search, and an album not in the browse falls back to the search
- [x] 2.4 Run `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` and verify everything passes

## 3. Four items at a time

- [x] 3.1 In `Agent::run`, process each batch four at a time (`buffer_unordered`), in waves by kind (artists, movies and shows, then albums, then seasons and episodes); make the show cache a `tokio::sync::Mutex`, held across its TVmaze fetch. Items added by a running scan are skipped (the scan requests a run when done), so a run never takes an item before the scan has attached its NFO. Verified by the existing TV and music tests in `tests/metadata.rs` passing unchanged
- [x] 3.2 Test: with slow mock covers (1.5 s), at least two cover downloads are in flight at once (verified to fail with one item at a time)
- [x] 3.3 Run `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` and verify everything passes. The only failure, `transcode::conversions_are_capped`, also fails on `main` when the whole suite runs; it passes alone. Then restart the local server and compare albums per minute with the 35/min measured before
