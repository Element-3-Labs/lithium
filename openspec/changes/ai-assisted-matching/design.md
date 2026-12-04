# Design

## Context
- **Where matching gives up:** `metadata::Agent::match_item` searches the provider (`candidates`) and lets `scoring::pick` choose. With no pick, the item is set `unmatched`.
- **Re-searching:** `queue_refresh` sends unmatched items through matching again on every refresh, so an AI step there would pay again each time without a memory.
- **Secrets:** they are sealed with `share::secrets` (ChaCha20-Poly1305), as `api/connections.rs` does for Plex and the *arr tokens.
- **HTTP:** goes through the shared `reqwest` client.
- **Background work:** it is queued by setting `metadata_status = 'pending'` and calling `state.metadata.request()`, as `POST /matches/check` does.

## Goals / Non-Goals
- **Goal:** one small, provider-neutral call: in go file facts, out a search query. Everything after it (search, scoring, doubtful flags, the Matches page, the keyboard walk) is the existing code.
- **Non-goal:** letting the model pick a provider entry, tool use, agents, or batching.

## Decisions

### 1. Three protocols, nine kinds
There's no official Anthropic SDK for Rust, so every service is called over HTTP with `reqwest`.
- **`anthropic`:**
  - Request: `POST {endpoint}/v1/messages` with `x-api-key` and `anthropic-version: 2026-10-21`.
  - Answer shape: `output_config: { effort: "low", format: { type: "json_schema", schema } }` constrains the answer to the schema.
  - Defaults: the model id suggested in the form is `claude-opus-5-5`; the admin may pick another. `max_tokens` is 4096, which leaves room for thinking at low effort.
  - Checks: `stop_reason: "refusal"` or `max_tokens` counts as "no answer".
- **`openai`:**
  - Request: `POST {endpoint}/chat/completions` with `Authorization: Bearer` and `response_format: { type: "json_schema", json_schema: { name, schema, strict: true } }`.
  - Covers OpenAI, Mistral, OpenRouter and Gemini (its OpenAI-compatible endpoint), Ollama, LM Studio and any compatible server.
  - Fallback: when a server rejects `response_format` (older local servers), the request is retried once with the schema stated in the prompt, and the answer is parsed as JSON.
- **`azure`:** the same body at `{endpoint}/openai/deployments/{model}/chat/completions?api-version=2024-10-21`, with an `api-key` header. The model id is the deployment name.
- **Why:** each extra protocol is code to keep. These three reach every service asked for, and the kinds are only presets (endpoint, whether a key is required, a placeholder model id).

### 2. What the model is asked
- **System prompt:** fixed and short: "You identify media from file paths. Answer with the most likely title as published…", plus the kind.
- **User message:** the facts as JSON: kind, library name, the file's last two folders and name, parsed title and year.
- **Answer schemas, per kind:** `{title, year|null}` for movies and shows, `{artist}` for artists, `{artist, album}` for albums.
- **No other data** leaves the server: no full paths, user names or other titles.
- **Why not let it choose among candidates:** the provider's scoring already weighs year and runtime, and the person chose "provider decides". The model only fixes the query.

### 3. Where it plugs in
In `match_item`, at the `scoring::pick == None` branch, for movie, show, artist and album:
1. If a model helps matching and `items.ai_tried` isn't that model's id, record `ai_tried = model id` first, so a crash doesn't make it ask again. Then call the model.
2. Build a `Wanted` from the answer and search with the existing `candidates_for(kind, query, year)`. For an album, the query is "artist album" as the search by hand already does.
3. Run `scoring::pick` and continue down the normal path (fetch, apply, `record`).
4. When the model found it, add the note "Found by AI (name) from the file name" to the verdict's notes. A clear pick stays clear; Matches lists only doubtful ones, as today.
5. Otherwise the item is `unmatched`.

`POST /matches/ai/run` clears `ai_tried` and sets those unmatched titles `pending`, so the agent runs them again with the model.

### 4. Storage (migration 0057)
- **New table:** `ai_models(id, name, kind, endpoint, model, api_key_sealed, created_at)`.
- **New column:** `items.ai_tried INTEGER` (the model id last asked; deleting a model leaves stale ids, which simply differ from the next model).
- **Setting:** the chosen model is kept in the existing settings key/value table, as `matching_ai_model`.

### 5. Web
- **Models page:** Server settings → Models (`pages/server/[key]/settings/models.tsx`). It reuses the settings-card pattern of Connections: one card per model, plus "Add a model" with the kind first; choosing a kind fills the endpoint and the placeholder model id. Each card has Test and Remove. A line under the title says what is sent: file paths of titles it can't match.
- **Matches header:** a "Help with AI" select (None, then each model), and "Match the unmatched with AI" when a model is chosen and there are unmatched titles. The button says how many were queued, a "nothing happened / how to" notice under the no-it-worked-toasts rule.
- Everything works with a D-pad, like the existing settings pages.

## Risks / Trade-offs
- **[Cost]** Large libraries with many unmatched titles cause one call each. → At most once per title and model. Low effort and a tiny answer. The run button says how many it queued before anyone has to look at a bill.
- **[Privacy]** File paths go to a third-party service. → Off by default. The page says so. Only a file's last two folders and its name are sent. Local kinds keep it at home.
- **[Wrong matches]** The model can be wrong. → It never chooses the entry: the provider and scoring still have to agree, and doubtful picks are flagged and listed for review.
- **[Rate limits, slow local models]** → Calls run in the metadata agent, one at a time like provider calls, with a 60 s timeout. Errors leave the title unmatched and are logged, never failing a scan.
- **[API drift]** → The three request builders are small, isolated and covered by tests against recorded responses.

## Migration Plan
Migration 0057 is additive; no model is chosen after upgrading, so behavior is unchanged. Rollback: an older binary ignores the new table and column.
