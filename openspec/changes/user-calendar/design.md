# Design

## Context
- Discover already runs in the browser for every user:
  - TMDB through `lib/discover/tmdb.ts`, with a key that is optional at build time;
  - TVmaze schedules through `schedule()` / `parseSchedule()` in `lib/discover/tvmaze.ts`;
  - `DiscoverTile`, with its badges and "Request to add" menu;
  - `useTileStatus`, which tells whether a title is here or requested.
- The title page handles provider refs (`tmdb-603`, `tvmaze-169`) for titles that aren't here.
- The admin calendar (`pages/server/[key]/calendar.tsx`) already has the week navigation and day labels, but it calls admin-only endpoints.
- `hereOn` checks each title with one `GET /items/lookup` per title and server. A week of TVmaze schedules has several hundred shows, so "Only my libraries" can't be built on that.

## Goals / Non-Goals
**Goals:**
- No new server-side provider calls.
- One request per server to know what's here.
- Reuse the Discover tile and the title page unchanged.

**Non-Goals:**
- Sharing code with the admin calendar beyond copying its small date helpers. Its data and actions (wanted list, statuses) are different.

## Decisions
- **Gather in the browser, check on the server.**
  - Providers are queried client-side, like Discover. Their answers are cached by `cached()`, and the providers' rate limits apply per user, not per server.
  - Only "which of these are here" goes to the servers, through the new `POST /items/present`.
  - Alternative rejected: a server endpoint that gathers the schedule itself. It would duplicate the client TMDB/TVmaze code in Rust and need the TMDB key on the server.
- **`POST /items/present` returns `Vec<bool>` in input order.** The client already has the titles, so it only needs flags.
  - It reuses the lookup query of `GET /items/lookup`: the same `item_visible` rule and the same `json_extract(external_ids)` match. The query is moved into a helper and run once per title. Per-title indexed SQLite queries are fast enough for 1000.
  - POST, because 1000 titles with ids don't fit in a URL.
- **Match shows on several ids.** Library shows matched through TVDB/TMDB often lack a `tvmaze` id. TVmaze's `externals` (`thetvdb`, `imdb`) are therefore kept on `Found.ids` and sent along with the ref's own id.
- **`hereOn` switches to the batch check**, in chunks of 1000 per server. This keeps a single code path, and Discover gets faster.
- **Movies:**
  - Source: TMDB `/discover/movie` with `primary_release_date.gte/lte`, `region` and `with_release_type=2|3|4|5`, popularity order, at most 5 pages.
  - Release type comes from `release_date` only (TMDB discover gives one date). The subtitle is "In cinemas" for a theatrical release, else "Release".
- **Episodes:**
  - Source: TVmaze `/schedule?country=<region>` plus `/schedule/web`, for each of the 7 days.
  - One entry per show per day, carrying the first episode's code and title and "+ N more".
- **Layout:** a sideways-sliding strip of 300 px day columns (the `.bleed` scroller Home's rows use), as tall as the window, each scrolling on its own, with compact entries (a small cover from TMDB's 92 px size or TVmaze's medium image), so the page is a quick look. The strip's own `scrollLeft` brings today first (`scrollIntoView` would also shift the page). Entries reuse the Discover tile's menu actions (`ItemContextMenu`) in a one-line `CalendarEntry`. Home's row keeps poster tiles like the other Home rows.
- **Filtering:**
  - "Only my libraries" keeps the titles that are here.
  - "Everything" keeps at most 40 per day; movies and shows take turns because TMDB popularity and TVmaze weight don't compare.
  - Genre and network options are built from the loaded week.
- **State:**
  - The week, kind, genre, network and the "Only my libraries" flag (`mine=0`) live in the URL.
  - The flag's last value is also saved in `localStorage` (guarded with try/catch) and used when the URL has none.
- **Home row:**
  - The same loader runs for today plus 6 days, with only shows and movies that are here.
  - It sits behind a client-only `coming` flag in `HomeSections`, on by default. The flag is not sent to `/home`.
  - The row's "Show all" links to Calendar instead of expanding.

## Risks / Trade-offs
- [A library show airing only outside the person's region is missed] → `shortcut:` comment. TVmaze's `/schedule/full` covers every country but is several MB.
- [Popular weeks have more than 100 movies] → at most 5 TMDB pages. A rare library match beyond them is missed. Accepted, and noted with a `shortcut:` comment.
- [Up to 14 TVmaze requests per week viewed] → TVmaze allows 20 requests per 10 s, and answers are cached per session. Weeks load lazily, only when navigated to.
- [`POST /items/present` lets a user probe for titles] → it reveals no more than `GET /items/lookup`, under the same visibility rules.
