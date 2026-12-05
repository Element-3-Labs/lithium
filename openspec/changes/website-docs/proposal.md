# Proposal

## Why

Lithium now has an API with scoped tokens, an MCP endpoint for agents, a standalone server with flags and a config file, remote access, LAN discovery and network shares. The website explains none of it. Self-hosters and developers have to read the source.

## What Changes

- A Documentation section on the website, `/docs/`, in the header nav and the footer. Its pages are Markdown in a new `docs` collection:
  - Overview
  - Install & run
  - Configuration
  - Networking & remote access
  - REST API
  - API tokens & scopes
  - Agents & MCP
- An API reference at `/docs/api/reference/`, generated at build time from the server's OpenAPI document. `packages/api-client/openapi.json` is now committed, and CI fails when it drifts from the server.
- Site tests check the docs against the code:
  - every `LITHIUM_*` variable is documented;
  - every write a Control token may make is listed;
  - every MCP tool is listed;
  - the reference lists every operation.
- Settings → Agents & API in the app links to the MCP page.

## Non-goals

- Search across the docs, versioned docs, translations, or an interactive "try it" console.
- Deploying the site (only when asked).

## Capabilities

### Modified Capabilities
- `website`: gains the Documentation section and the generated API reference.

## Impact

- `apps/site`: a new content collection, pages, nav, styles and tests.
- `packages/api-client/openapi.json`: committed. `.gitignore` and `lithium-ci.yml` change accordingly.
- `apps/web`: one link.
