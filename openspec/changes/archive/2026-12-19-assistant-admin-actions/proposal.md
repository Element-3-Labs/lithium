# Proposal

## Why

The assistant only proposes buttons, so an admin who asks it to pause a download, approve a request or change a setting still has to do it by hand. Admins want it to run the server for them, with the same tools agents get over MCP, without letting a misread sentence delete things or touch settings unseen.

## What Changes

- An admin's assistant gets the MCP tools (`api_call` included) and acts as that admin, within their token's scope.
- Changes fall into eight groups (Downloads, Requests, Wanted list, Library upkeep, Download settings, Indexers & subtitles, Users & access, Libraries & server), each with a switch in Server settings › AI models › Assistant, all on by default.
- Everyday changes run at once. Deleting, and every change to settings or users, waits on a card under the answer: what it does and exactly what it sends, with Apply and Cancel. Apply goes through a new `POST /assistant/apply`, which checks the change again.
- Never, whatever the switches: tokens, sign-ins, link codes, AI models, the assistant's own settings, restores, updates and the person's own account.
- An admin's assistant gets 16 tool rounds instead of 8.
- Web, desktop, phones, TVs (web UI) and Apple TV show the card; the switches are in the server settings (web and desktop).
- People who aren't admins keep today's assistant.

## Capabilities

### New Capabilities
- `assistant-admin`: what an admin's assistant may change on the server, how changes are confirmed, and the switches that limit it.

### Modified Capabilities

## Impact

- Server: `api/assistant.rs`, new `api/assistant_admin.rs`, `auth.rs`, `mcp.rs`; new setting `assistant_admin_groups`; new endpoint `POST /assistant/apply` (admins).
- API client regenerated; `packages/core` change helpers; web panel and AI models settings; Apple TV panel.
- Website: catalog entry, agents feature page, `docs/mcp.md`.
