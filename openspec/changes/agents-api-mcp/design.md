## Decisions

- **Tokens are sessions** (`kind = 'api'`, `scope`, `expires_at`): hashing, revocation, `last_used_at` and the person's rights are reused. Device sessions keep their 90-idle-days expiry; tokens only expire at `expires_at`.
- **One scope check in `require_auth`**: `read` = GET (and POSTs that only read), `control` = read plus an allowlist of everyday writes, `full` = all. Role checks in handlers still apply on top.
- **MCP is hand-rolled** (initialize, ping, tools/list, tools/call; stateless; JSON only), about 300 lines, rather than a new dependency. Bearer only — never the cookie — so a web page can't drive it. No OAuth yet.
- **Tools call the API router in-process** (`oneshot` with the caller's token): no duplicated logic, the same validation and checks.
- **Apps talk over their existing event socket**, like casting receivers: the report and replies are client messages, so an app leaves the list when its socket closes. Commands wait up to 10 s for the reply.
- **Commands reuse the app's levers**: navigation, the voice executor (`actOnSpeech`, kept quiet for agents), player controls, and the palette's actions of what's open.
