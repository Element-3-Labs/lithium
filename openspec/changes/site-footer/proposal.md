# Proposal

## Why

The footer was a big floating card with one long Product column of eleven links: heavy, and organised differently from the menu above it.

## What Changes

- **No card:** the footer sits on the page's ground, under a faint full-width line like the hero's guide lines.
- **Columns that mirror the menu:** the brand and its one-line licence note, then Media, Devices, Product (Features, Compare, Download, Documentation, Donate) and Project. Links are muted and brighten on hover or focus.
- **A bottom bar:** the legal links and Cookie settings on one line, the screenshots' credit note beside them, under another full-width line.
- **Phones:** the link columns sit two by two.

## Capabilities

### Modified Capabilities
- `website`: the footer.

## Impact

- `apps/site`: `layouts/Base.astro`, `styles/site.css` (`.footer-link`).
