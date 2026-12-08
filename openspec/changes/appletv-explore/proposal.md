## Why

Phase 5 of making the Apple TV app match the web UI's TV mode 1-for-1. Search, Discover, Calendar, Requests and Playlists were "Not on Apple TV yet" pages. Home had no "Coming this week" row, and a provider title's tiles couldn't say whether it was here or asked for.

## What Changes

- The web's pure code for these screens moves into `@lithium/core` with its tests, and the web imports it with no behaviour change:
  - ListenBrainz;
  - Discover's rows and search;
  - the calendar's week (`weekReleases`, `filterReleases`, `releaseIsMine`, `libraryArtists` with each app's page reader, and the day labels);
  - Search's sections;
  - tile presence (`betterPresence`, `presenceQuery`, `requestKey`, `tileStatus`);
  - Discover's "For you" seeds (`seedsOf`, `watchedOn`);
  - smart playlists' `ruleChips` and `SMART_SORTS`.
- Apple TV screens, as the web's, in its words:
  - **Search**: the tvOS field first (select opens the keyboard; Siri dictates into it); "In your libraries" with Load more; "More titles" from the providers.
  - **Discover**: Movies, Shows and Music; genres; the provider rows with "Show all" pages; a search of the providers. Focus lands on the first tile.
  - **Calendar**:
    - the week's seven days side by side, each scrolling on its own, with today ringed and focused;
    - Previous week, This week and Next week;
    - the kinds, Genre and Network, and "Only my libraries" (kept on the device).
  - **Requests**:
    - ask for a movie, a show or an album (search, then "Send my request");
    - "What you asked for", with Open once the title is here, or Withdraw while it waits;
    - no admin actions.
  - **Playlists**:
    - the grid: All, Mine, Shared with me, "Find a playlist", and a new list with what it takes;
    - each cover's menu: Open, Play, Shuffle, Add to queue, Show on Home, Pin to sidebar, Leave, Delete;
    - a playlist's page: Play, Shuffle and ⋯; entries with "Play from here" and a menu (Play next, Add to queue, Go to album, Move up, Move down, Remove), and Remove;
    - opening it marks it seen.
- Provider titles:
  - Their tiles (Discover, Search, Home, an artist's albums not here) and calendar lines say Available, Stream, Checking… or Requested, and tint the page with the title's artwork.
  - Their menu holds Open, Request to add and Add to a streaming library. The title page acts on `?do=request` and `?do=stream&in=<library>`.
- **Home** gains "Coming this week" after "New episodes for you": the week's releases from the person's libraries, with its kinds and "Show all" (the Calendar).
- e2e: `appletv.mjs` walks Search, Discover, the Calendar, Requests and a playlist; `appletv-parity.mjs` adds search, discover, calendar, requests, playlists and playlist.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app's Search, Discover, Calendar, Requests and Playlists match the web UI's TV mode, and Home shows "Coming this week".

## Impact

- `@lithium/core` gains `discover/{listenbrainz,rows,search,calendar,presence}.ts` and `searchSections.ts`. The web's `lib/calendar.ts`, `lib/searchSections.ts` and `lib/discover/*` re-export them, and its tests move to core.
- `apps/appletv`:
  - the five pages and `discover/[row]`;
  - components `DiscoverTile`, `CalendarEntry`, `PlaylistCover` and `PlaylistMenu`; `TileBadge` with every state; `ui` gains SearchField, Pill and Notice;
  - libs `discover`, `requests`, `libraries`, `playlists`, `calendar` and `landing`;
  - `useFocusArtwork().featureTitle`.
- No server change.
