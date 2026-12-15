## Context

`ai.rs` asked models for one JSON answer (matching). `mcp.rs` already runs tools through the API router with the caller's token. Voice commands on the web and the Apple TV act on clear matches and otherwise show choices.

## Decisions

- **Tools run through the API, in process, with the caller's token** (`mcp::run`): permissions, kids' ratings and token scopes apply with no second check. The router reaches the handler as an `Extension` layer on the outer router (no reference cycle).
- **The model never acts.** Its `answer` tool returns item ids and actions; the server keeps only titles the person may see, admin actions for admins, and drops incomplete actions. The app runs a button when pressed, through endpoints that exist.
- **One loop, bounded**: 8 tool steps and 120 s; the last step offers only `answer`.
- **People's own models are theirs**: `ai_models.owner_id`; used only for their owner; a non-admin's endpoint may not be on the server's network (the notification channels' guard), checked on create, update, test, catalog and use.
- **Recaps** use the overviews of episodes before the next one, never after; cached in `assistant_recaps`.
- **Translation** works on the session's track (embedded or external alike), in batches of 60 cues, each batch asked twice at most; the count must match.
- **The button choice** is a per-person setting synced across servers (`assistant_button`).
- **Apple TV** has no keyboard worth typing a key on: its own models are listed, and a QR code opens the web page to add one (approved).

## Risks

- A model that ignores the tools answers with words only: shown as is.
- Costs: every call is recorded per model, shown on the models pages.
