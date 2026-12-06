# Proposal

## Why

About 30 features have shipped since the last website update (`website-new-features`). They include notifications on each person's own channels, the desktop tray mini player, apps that control each other, OMDb scores with rating icons and a sort source, and languages and streaming permission per indexer. The token levels went from three to four. The Raycast extension is built but not published. The website, the docs and the README show none of it, and the token pages are out of date.

## What Changes

- **A "Coming soon" mark:** an optional `soon` flag on feature sections, catalog entries and home chips. Raycast uses it.
- **Feature pages, new sections:**
  - Streaming: "Every app is a remote" (new `RemoteControl` diagram).
  - Apps: "A mini player in your menu bar", and "Hear about it where you are" (new `NotifyChannels` diagram).
  - Navigation: "Lithium in Raycast" (coming soon).
  - Library: "Scores you can trust".
- **Feature pages, updated points:** Agents (four token levels, adding to an app's queue), Automation (languages, streaming permission, wanted interval), Discover (Top listened), Apps (update progress).
- **`TokenScopes` diagram:** shows four levels.
- **Catalog:** new and rewritten entries.
- **Home page:** two new highlights ("Every screen is a remote", "Hear the moment it's ready") and more chips.
- **README:** new feature bullets.
- **Docs:** a new `notifications` page, plus sections in install, indexers, streaming libraries, wanted and matches.
- **Screenshots:** retaken from the demo server. The equalizer step follows the new Settings layout.

## Non-goals

- Features not built yet (the mpv player).
- Deploying the site (only when asked).

## Capabilities

### Modified Capabilities
- `website`: the feature pages, catalog, home page, docs and README cover the features shipped since the last update; Raycast is marked as coming soon.

## Impact

- **`apps/site`:** content, catalog, diagrams, home page, docs, screenshots and the screenshot script.
- **`README.md`.**
