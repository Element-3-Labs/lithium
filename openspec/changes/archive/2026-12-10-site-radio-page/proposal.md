# Proposal

## Why

Lithium has had a Radio library since 0.5.1 (PRD FR-19), but the website's Media menu, home page and footer still list only Movies, TV Shows and Music. The feature is only in the docs (`/docs/radio/`), where people looking at what Lithium does won't find it.

## What Changes

- A **Radio** media page at `/radio/`, like the Movies, TV Shows and Music pages, from a new `src/content/media/radio.yaml`. Sections:
  - finding stations in a directory of tens of thousands (Radio Browser), by name and country, or adding one by its stream address, `.pls` or `.m3u`;
  - stations checked before they're kept;
  - listening live in the music player, with media keys and Next/Previous between stations;
  - played straight from the station, never through your server;
  - who chooses the stations (owners and admins) and who listens (everyone with the library).

  Each section links to the docs where it helps.
- A drawn **LiveStation** diagram (a station list and the music bar showing Live), in the style of the site's other diagrams. It stands in for screenshots, so no station's logo or brand appears.
- Radio in the **Media menu**, the **footer** and the home page's **"Made for each kind of media"** grid, which becomes two columns on tablets and four on wide screens. The Radio tile shows the diagram instead of a screenshot.
- The site search finds the page.

## Capabilities

### New Capabilities
- `website`: the capability the in-flight `marketing-website` change introduces (its "Pages by media type" requirement). This change adds Radio to the media pages.

### Modified Capabilities
None in `openspec/specs/`.

## Non-goals

- New screenshots: real stations' logos are other people's brands, and the screenshot pipeline shows only credited works.
- Changes to the app's radio feature or its docs page.

## Impact

`apps/site/src/content/media/radio.yaml`, `src/data/site.ts` (media list), `src/components/icons.ts` (a `radio` icon), `src/components/diagrams/LiveStation.astro` and its registration (`content.config.ts` diagram list, `Visual`), `src/pages/index.astro` (grid and tile), e2e `tests/e2e/pages.mjs` (covers the route automatically) plus a check in `tests/e2e/media-menu.mjs`.
