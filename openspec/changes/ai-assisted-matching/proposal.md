# Proposal

## Why
Matching (FR-10) gives up when a file name is too far from the provider's title: a real library had 572 titles left unmatched ("150.900 Cd 2", "Fauve - 150.900 - 15 - Rideau.flac", scene names, foreign titles). A language model reads such names the way a person does, so it can turn them into a title the providers find, without the person fixing each one by hand (W5).

## What Changes
- **Server settings → Models**: admins add AI models. Hosted services (Anthropic Claude, OpenAI, Google Gemini, Mistral, OpenRouter) and private ones (Ollama, LM Studio, Azure OpenAI, any OpenAI-compatible endpoint). Each has a name, a kind, an endpoint (prefilled per kind), a model id and an API key, sealed at rest and never sent back. A Test button checks that it answers.
- **Matches → "Help with AI"**: admins choose one model (or none, the default) to help matching.
- **Matching:** when the normal search finds nothing that fits, the chosen model reads the file path and what was parsed from it. It returns a cleaner title and year, or artist and album. Lithium searches the provider again with it, and the usual scoring decides:
  - a clear match is matched;
  - an unclear one is doubtful, listed in Matches, marked "found by AI";
  - nothing found stays unmatched, as today.
- **When it runs:** automatically for titles being matched, at most once per title and model. A Matches button, "Match the unmatched with AI", queues the titles already unmatched in the background.
- **No model chosen:** matching works exactly as today.

## Capabilities

### New Capabilities
- `ai-models`: the AI models a server knows, how they are set up, kept and tested, and which one helps matching.

### Modified Capabilities
- `metadata`: matching gains an AI-assisted step after the normal search, and a way to run it on titles already unmatched.

## Impact
- **Server:**
  - migration 0057 (`ai_models` table, `items.ai_tried`, the matching model setting);
  - `api/models.rs` (CRUD and test), `ai/` (one request per protocol), `metadata/mod.rs` (the fallback);
  - `api/matches.rs` (`POST /matches/ai`);
  - OpenAPI and `packages/api-client` regenerated.
- **Web:** `pages/server/[key]/settings/models.tsx`, a "Models" link in the server settings, and the Matches header (model choice and the button).
- **Privacy:** file paths of unmatched titles are sent to the chosen model's service. The Models page says so, and a local model keeps them at home.
- No new crate: `reqwest`, `serde_json` and the existing secret sealing are enough.

## Non-goals
- No AI anywhere else (search, recommendations, requests, subtitles).
- The model never chooses the provider entry itself, and never writes metadata. It only suggests what to search.
- No per-library model choice, no usage or cost tracking, no streaming.
- No bundled model or model download; local models run in the person's own Ollama or LM Studio.
- Episodes, seasons and tracks still follow their show or album, as today.
