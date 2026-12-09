# Design

## Context

Media pages are YAML entries in `src/content/media/` rendered by `[media].astro` through `TopicPage`; `src/data/site.ts` `media` feeds the Media menu, the footer, the home grid and the search. Sections take a `shot` (a capture from `scripts/screenshots.mjs`) or a `diagram` (an Astro component in `src/components/diagrams/`, named in the `diagram` enum of `content.config.ts`).

## Decisions

**1. A diagram, not screenshots.** A capture of the Radio library would show real stations' logos. `LiveStation.astro` draws, with the site's tokens, a short list of made-up stations (name, country, codec · bitrate, a generic radio glyph instead of a logo) and the music bar below with a **Live** badge and no progress bar. The other diagrams are built the same way, around 30–60 lines each.

**2. Home grid of four.** `md:grid-cols-3` becomes `sm:grid-cols-2 lg:grid-cols-4`. The tiles keep their 4/3 picture; Radio's tile renders the diagram in that frame (`tileShot` gets no entry; the tile falls back to the diagram). Four tiles at about 280 px wide still read well at 1200 px; checked at 1440 and 390 px.

**3. Copy.** Facts come from PRD FR-19 and `docs/radio.md`: Radio Browser named once, with its station count rounded ("tens of thousands"); the `http://` stream limitation in a browser on an `https://` address stated plainly. `order: 4`, so the "next" link cycles Music → Radio → Movies.

## Risks / Trade-offs

- [A 4-column grid squeezes the tiles' blurbs] → blurbs are one short line; checked in the screenshots at each width.
