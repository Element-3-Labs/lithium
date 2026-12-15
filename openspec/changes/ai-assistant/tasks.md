## 1. Server

- [x] 1.1 Migration 0101: model owners, "for everyone", tools check, person's model, recaps cache
- [x] 1.2 `ai::chat` with tool calling (Anthropic, OpenAI formats), `calls_tools`; unit tests
- [x] 1.3 Models: owners, `/me/models`, everyone's flag, tools check on test
- [x] 1.4 `/assistant`, `/assistant/settings`, `/me/assistant`, `/assistant/recap`
- [x] 1.5 Subtitle translation endpoint
- [x] 1.6 Integration tests `tests/it/assistant.rs`, `tests/it/models.rs`

## 2. Web and core

- [x] 2.1 `packages/core/src/assistant.ts`; settings section; tests
- [x] 2.2 Button, ring, panel; ⌘I; voice fallback; palette; shortcuts list
- [x] 2.3 Previously on…; Translate to …
- [x] 2.4 Settings → AI assistant; models editor shared with the admin page; Assistant card
- [x] 2.5 Unit tests `tests/assistant.test.ts`, `tests/shortcuts.test.ts`
- [x] 2.6 E2e `apps/web/tests/e2e/assistant.mjs` (Chrome, a fake model); `shortcuts.mjs` checks ⌘I

## 3. Apple TV

- [x] 3.1 Button, ring, panel answered by dictation; voice fallback; remote buttons list
- [x] 3.2 Previously on…; Translate to …; settings (your models by QR); synced button choice

## 4. Website and docs

- [x] 4.1 Catalog entries; "Ask Lithium" and "Your models" on the agents page; movies, shows, music points
- [x] 4.2 READMEs

## Per-person access to the server's models
- [x] Migration 0102: `users.server_ai` (null: local accounts yes, friends no); `/users/{id}` sets it; `/me/assistant` says `server_models`
- [x] The server's models are left out of what a person may use without it (admins always may)
- [x] Web: "Can use this server's AI models" in the user dialog; the person's AI assistant settings ask for their own model
- [x] Apple TV: the same note in Settings → AI assistant
- [x] e2e `apps/web/tests/e2e/assistant.mjs`: the admin closes the server's models to Sam, who is asked for their own, then opens them again
