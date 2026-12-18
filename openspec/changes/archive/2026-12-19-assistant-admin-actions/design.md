# Design

## Context
The assistant (`api/assistant.rs`) runs a tool loop with the asker's own token: tools call the API in-process (`mcp::run`), so permissions and token scopes apply. The MCP endpoint (`mcp.rs`) already turns its tools, `api_call` included, into API calls (`request_for`). Token scopes (`auth.rs`) classify writes with `METHOD /path/*` rules.

## Decisions
- **Reuse the MCP tools.** For admins, `tool_defs` adds `mcp::tools()` (those whose names the assistant doesn't already have), each with an optional `summary` argument for its card. Calls go through `mcp::request_for`, then a policy, then `mcp::run` with the asker's token. No second set of write tools to keep in step.
- **A policy by path, `api/assistant_admin.rs`.** `decide(method, path, allowed)` returns Run, Confirm or Refuse. Order: a write on the never list is refused; reads run; a write in a group runs or waits (deletes, the settings and users groups) if the group is on; an everyday write (a `control` token's writes) runs, or waits when it deletes; anything else is refused. A unit test walks every write of the OpenAPI document, so a new endpoint is placed on purpose.
- **Cards come only from the server.** The model can't emit `apply` actions; changes it asked for that must wait are kept by the tools and added to the answer. Apply (`POST /assistant/apply`, admins) runs `decide` again, so a forged card gets no more than the tools would.
- **Switches in the assistant's settings.** `admin_groups` joins `AssistantSettings` (default: all), stored as JSON in `assistant_admin_groups`. The assistant's own settings are on the never list, so it can't widen its powers.
- **More rounds for admins** (16): acting on several things takes more calls.

## Risks / Trade-offs
- A card's outcome lives in the card: reopening the panel offers Apply again; the server refuses what's gone. → Acceptable; noted with a `shortcut:` comment.
- Lists already open don't refresh after an Apply (no global invalidation); pages reload their data when opened, and Downloads follows server events.
- A path policy can't see a body: a group decides for the whole endpoint. Owner transfer isn't possible through the API, so no body check is needed.
