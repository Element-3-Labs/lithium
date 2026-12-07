# Proposal

## Why

The website's top menu had grown to Media, Devices, Features, Compare, Download and Docs. Features and Compare both answer "what is Lithium, and why it": grouping them makes the menu shorter and calmer.

## What Changes

- **A Product dropdown** in the top menu, after Media and Devices, holding Features and Compare, each with a one-line description, like the other dropdowns. It is marked current on either page.
- The menu then reads: Media, Devices, Product, Download, Docs.
- The phone menu lists Features and Compare as their own group, like the other dropdowns' links. The footer is unchanged.

## Capabilities

### Modified Capabilities
- `website`: the top menu.

## Impact

- `apps/site`: `data/site.ts`, `layouts/Base.astro`.
