# Proposal

## Why

Search mixes every kind of title and finds only top-level items: an artist, never their albums or songs. With thousands of titles across libraries, people want to narrow a search to what they are after (a film, a show, music), to a period, or to what a streaming service they pay for carries (FR-2 Unified search).

## What Changes

- `GET /api/v1/search` takes `kind` (any item kind; then it matches that kind at any level, so albums and songs are found) and `year_from` / `year_to`.
- Search (web and every app built on it, and Apple TV) gets filters:
  - Kind: All · Movies · TV Shows · Music · Videos · Radio. Only kinds the person's libraries have are offered.
  - Year: by decade.
  - Platform (streaming service): the region's main services from TMDB's watch providers (JustWatch data, credited). Shown only when TMDB is available.
- Music search finds artists, albums and songs. Under All, albums and songs show in their own rows.
- The filters are kept in the address, so Back and shared links keep them.

## Non-goals

- Filtering by genre, rating or language (Discover and library pages already do those).
- Storing watch providers on the server or showing them on title pages.
- Platforms for music or radio.

## Capabilities

### New Capabilities
- `search-filters`: the Search page's kind, year and platform filters, and its music rows.

### Modified Capabilities
- `library-browsing`: "Search across libraries" takes a kind and a year range, and finds albums and songs by kind.

## Impact

- Server: `crates/lithium-server/src/api/search.rs` (query parameters, SQL), its integration tests.
- Shared: `packages/core` (filters, TMDB watch providers, search sections).
- Web: `apps/web/src/pages/search.tsx`. Apple TV: `apps/appletv/src/app/(app)/search.tsx`.
- Website: catalog and the navigation feature page. E2E: `search-filters.mjs`, `search-people.mjs`.
- API client regenerated (new query parameters).
