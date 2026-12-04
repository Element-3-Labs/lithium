# Tasks

## 1. Models on the server

- [x] 1.1 Migration 0057 (`ai_models`, `items.ai_tried`); `api/models.rs`: list, create, update, delete for admins. Keys are sealed with `share::secrets`, never returned (`key_set`), and kept when saved empty. Endpoint, name and model id are checked, and endpoints default per kind. Verify: `tests/it/models.rs` (CRUD, 403 for non-admins, 400s, the key never in a response, sealed in the database).
- [x] 1.2 `ai/`: one request builder and answer parser per protocol (`anthropic`, OpenAI-compatible with a fallback without `response_format`, `azure`), a 60 s timeout, and errors carrying the service's message without the key. `POST /models/{id}/test`. Verify: unit tests on recorded request and response bodies, plus an integration test against a stub HTTP server (success, 401, refusal, malformed JSON).

## 2. Matching with a model

- [x] 2.1 `GET`/`PUT /matches/ai` (the chosen model; cleared when it's deleted). In `match_item`, the fallback at "no pick": ask once per title and model (`ai_tried`), search with the answer, score, and add the "Found by AI" note. Model errors leave the title unmatched and don't fail the scan. Verify: `tests/it/metadata.rs` with a stub model and a stub provider: an album found from its folder name, not asked twice, a model down leaving it unmatched, no model meaning no call.
- [x] 2.2 `POST /matches/ai/run?library=`: re-queues the unmatched titles, clears `ai_tried`, and answers the count; `400` without a model. Regenerate the OpenAPI client. Verify: integration test; `pnpm typecheck`.

## 3. Web

- [x] 3.1 Server settings → Models: cards, Add a model (kind first, endpoint and model id prefilled), Test, Remove, the privacy line. Verify: e2e `tests/e2e/models.mjs` in Chrome with the test endpoint stubbed (add, key hidden after save, test result shown, remove).
- [x] 3.2 Matches: the "Help with AI" select and "Match the unmatched with AI", with its count notice; doubtful AI finds show their note. Verify: the Matches steps of `tests/e2e/models.mjs` (choose a model, run, the count shown, no model after removing it).

## 4. Spending

- [x] 4.1 Usage per call (Anthropic `usage`, OpenAI-style `usage`) recorded per model and month (migration 0059, `ai_usage`), prices per model, totals and cost in `GET /models`. Verify: integration test with a stub service reporting usage; cost computed; counts gone with the model.
- [x] 4.2 Models page: "Spent $1.20 this month · $4.56 in all · 100 calls" (tokens without a price), and price fields prefilled for Claude's models. Verify: `models.mjs` step.
