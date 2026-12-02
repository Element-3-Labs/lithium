# Tasks

## 1. Server: more titles visible
- [x] 1.1 Pending titles visible (item_visible, counts), with tests
- [x] 1.2 Check order by list position: already true (titles are inserted in list order, checks break ties by insertion order); no code needed
- [x] 1.3 add_title matches and checks at once (direct), with a test

## 2. Server: Home and present
- [x] 2.1 Home rows leave out streaming libraries (available, top, recent, rediscover), with a test
- [x] 2.2 POST /items/presence (here, stream, checking, none) next to present, with a test; API client regenerated

## 3. Web: flags and local first
- [x] 3.1 StreamFlag component; PosterTile shows it for streaming items
- [x] 3.2 hereOn/useTileStatus return stream; DiscoverTile and CalendarEntry show the flag
- [x] 3.3 Play prefers folder copies; SourcePicker lists them first and describes streams
- [x] 3.4 NotHere: Stream now

## 4. Web: Search local first
- [x] 4.1 searchSections (split and flag) with unit tests; the Search page shows both sections

## 5. Checks and deploy
- [x] 5.1 Full checks (fmt, clippy, 429 server tests, typecheck, 171 web tests), e2e home and queue in Chrome, Claudy redeployed (Piratebay: 644 titles shown, was 45)
- [ ] 5.2 e2e streaming (needs a TMDB key on the test server) and library (its jump-bar step times out, unrelated code) still to run green
