## Why
A site added from a definition (C411, say) answers "too many requests" (429) and Lithium rests it for an hour. Lithium causes it: it sends a site's requests back to back, though the definition can ask for a delay between them (`requestDelay`, read but never applied), and the searches it runs on its own for the wanted list ignore the rest after a 429 and the hourly budget. Only the streaming availability checks respect them.

## What Changes
- Requests to one site go one at a time, at least the delay its definition asks for apart (1 s when it asks for none).
- Searches the server starts on its own (a title added to the wanted list, the albums of a monitored artist, **Search all missing**) skip a site while it rests. A search a person starts for one title (**Search now**, the releases list, **Try a search**, playing a streaming title) still goes through.
- A rest outlives a restart: it is kept in the database.
- The indexer's line says it plainly: "Resting: searches by the server resume at 23:45. Your own searches still go through."

## Capabilities

### Modified Capabilities
- `indexers`: pacing and rests.

## Non-goals
- An hourly budget for the wanted list: a long list would wait hours, and the rest after a 429 already stops a flood.
- Pacing Torznab and Newznab feeds: Jackett and Prowlarr pace the sites behind them themselves.

## Impact
- Server: `acquire/budget.rs` (a third origin, rests kept), `acquire/cardigann/site.rs` (pacing), `acquire/monitor.rs` and `api/wanted.rs` (origins), a migration for the rest.
- Web: the indexer's line in Indexers.
- Website: the indexers guide. e2e: `apps/web/tests/e2e/indexer-catalog.mjs`.
