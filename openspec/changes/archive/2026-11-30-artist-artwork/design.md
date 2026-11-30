# Design

## Context

Four places compute `poster_url` in SQL with the same `CASE` expression: `api/items.rs` (every item list and page), `api/stats.rs`, `api/matches.rs` and `library/mod.rs` (library card samples). An artist's albums are its child items. Music libraries are exempt from the parental age filter, so an artist's albums are always visible to anyone who can see the artist.

## Decisions

- **Decided when the poster URL is read, not stored.** `poster_url(alias)` returns the item's own poster URL, or, for an artist, the URL of its newest album that has a poster. Nothing is copied, so a new album or a new cover shows up immediately and needs no migration. The alternative, copying the album cover into the artist's artwork, would duplicate files and go stale.
- **One helper replaces the four copies**, so every list shows the same image.
- **"Newest"** means `coalesce(air_date, year)` descending (MusicBrainz first release date), then the highest id.

## Risks / Trade-offs

- [The extra subquery runs for each artist row] → It only runs for artists without a poster, uses the `items_parent` index, and artists are few.
- [An artist's colour palette stays empty] → The UI already handles items without colours.
