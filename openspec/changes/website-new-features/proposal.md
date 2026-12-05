# Proposal

## Why

Since the website refresh, Lithium has gained AI agents over MCP with scoped tokens, a one-time import from Plex and the *arrs, Grab feedback, file destinations for downloads, and its Documentation section. Casting, streaming libraries, the server overview and network shares shipped earlier but are a single catalog line each. Visitors can't see any of it.

## What Changes

- A new feature page, `/features/agents/` ("Agents and your own tools"):
  - asking an agent;
  - token scopes;
  - the API;
  - docs written for your server.
- New sections on existing feature pages, each with a drawn diagram or a screenshot:
  - Automation: Grab, and see what happened; Coming from Plex or the *arrs.
  - Downloads: Know where every file lands.
  - Streaming: Cast to any screen; Play without keeping.
  - Library: Libraries on your NAS; Know what your server is doing.
- Seven new diagrams, in the style of the existing ones: AgentDrive, TokenScopes, ImportSuggest, GrabResult, FileDestinations, CastTargets, StreamOnly.
- Three new screenshots: `overview`, `network-share` and `docs`. Two scripts take them: `scripts/screenshots-more.mjs` (from a demo server) and `scripts/screenshots-docs.mjs` (from the site's preview).
- The features catalog:
  - a new group, "Agents and your own tools";
  - new and rewritten entries for import, Monitored, Grab, file destinations, casting, streaming libraries and Jobs.
- The home page: a highlight for AI agents, and agents and casting in its "more" list.
- `scripts/screenshots.mjs` reads the server key from `/api/v1/health`. The app no longer stores the page's own server in localStorage.

## Non-goals

- Redesigning existing pages, videos or animations.
- Deploying the site (only when asked).

## Capabilities

### Modified Capabilities
- `website`: the feature pages cover agents, import, Grab, file destinations, casting, streaming libraries, network shares and the server overview.

## Impact

- `apps/site` only:
  - content YAML and the catalog;
  - diagrams, `Visual.astro` and `content.config.ts`;
  - icons;
  - the home page;
  - screenshots and their scripts.
