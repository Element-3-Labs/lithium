# Proposal

## Why

The hero's star should be the app itself. Today the screenshot starts near the bottom of the first screen (770 px down in a 900 px window), under a network drawing that takes its own row, so visitors meet text and outlines before they see Lithium.

## What Changes

- **The screenshot rises:** less space above the headline, and the network drawing no longer takes a row of its own. At 1440 × 900 the screenshot starts about 140 px higher, with its first row of posters in view.
- **The screenshot grows:** its column widens from 1200 to 1320 px.
- **The app is the hub:** the server box goes; the devices' links rise from behind the screenshot, staying clear of the text.
- **A glow behind it:** the warm part of the hero's colour wash moves down behind the screenshot.

## Capabilities

### Modified Capabilities
- `website`: the homepage hero's layout.

## Impact

- `apps/site`: `pages/index.astro`, `components/HomeNetwork.astro`, `components/HeroMedia.astro`.
