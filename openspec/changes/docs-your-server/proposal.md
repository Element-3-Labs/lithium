# Proposal

## Why

The docs' commands and endpoints use generic values: `http://localhost:8730`, `<server>` and `lit_…`. Readers have to rewrite every snippet for their own install before they can copy it.

## What Changes

- A **Your server** panel at the top of each docs page, with:
  - the server address;
  - an optional API token;
  - the server's platform.
- Commands, endpoints and config snippets written with placeholders (`{{server}}`, `{{ws}}`, `{{host}}`, `{{token}}`, `{{archive}}`) show these values. Without them, or without JavaScript, they show working defaults.
- The address and platform are remembered in the browser. The token is kept for the tab only, and nothing is sent anywhere.
- Settings → Agents & API in the app links to the docs with its server address in the URL fragment, which the browser never sends to the website.
- The sidebar's group titles use the accent color.

## Non-goals

- Personalizing the API reference's operations beyond its intro.
- Copy buttons.
- Deploying.

## Capabilities

### Modified Capabilities
- `website`: the documentation adapts its commands to the reader's server.

## Impact

- `apps/site`: `src/lib/docsVars.ts`, `DocsSettings.astro`, `Var.astro`, the docs page and layout, docs content, styles, tests.
- `apps/web`: the docs link on the agents settings page.
