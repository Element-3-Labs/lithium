# Proposal

## Why

The server is half of Lithium, yet the website gives it one section at the bottom of the library page. Its stats, live health, full control from the app and easy install go unseen. Separately, the docs sidebar can't be scrolled with the wheel, because Lenis smooth scrolling takes the wheel for the page.

## What Changes

- **A new feature page, `/features/server/` ("A server you fully control"):**
  - runs anywhere;
  - every number on one page;
  - live health;
  - jobs;
  - full control from any app;
  - yours alone.
- **Two new diagrams:** `ServerHealth` and `ServerSettings`.
- **The library page** no longer carries the server section; it moved to the server page.
- **Catalog:** the server overview and jobs entries link to the new page, plus five new entries.
- **Homepage:** a "A server you fully control" section, after Downloads.
- **README:** a server bullet.
- **Docs sidebar:** `data-lenis-prevent` lets the wheel scroll it.

## Non-goals

- New screenshots.
- Deploying (only when asked).

## Capabilities

### Modified Capabilities
- `website`: a server feature page, and a docs sidebar that scrolls.

## Impact

- `apps/site`: content, diagrams, the catalog, the homepage and `DocsLayout.astro`.
- `README.md`.
