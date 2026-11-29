# Proposal: add-rich-metadata

## Why

Items show a title, year, overview, genres and artwork only. The owner wants the detail people know from Plex:
- who is in a movie or show, and what else they appear in;
- how it's rated by critics and audiences;
- runtime, tagline, studio or network.

The owner also wants to refresh metadata on demand for one item, a library, or everything. Today "Look it up again" exists only per item, and searches by title again, which can undo a match fixed by hand.

## What Changes

- **Cast and crew:**
  - Actors with character and photo; directors, writers and creators.
  - Sources: TMDB (movies and shows, with the TMDB key), TVmaze (shows, free), and TVDB (shows, optional key).
  - Each person is stored once, however many titles they appear in.
- **People pages:** a person's photo and the movies and shows they appear in, limited to what the viewer can see (library access and kids profiles apply).
- **Scores:**
  - TMDB (movies and shows) and TVmaze (shows), with no extra key.
  - IMDb, Rotten Tomatoes and Metacritic through an optional OMDb key.
  - TVDB has no audience score; it supplies cast and content ratings.
- **More details:** runtime, tagline, studios or networks.
- **Refresh:**
  - Targets: one item, one library, or all libraries.
  - Two modes:
    - **Fill in missing info:** quick; only what's absent, plus unmatched items searched again.
    - **Replace all info:** everything re-downloaded.
  - Both keep the current matches: matched items are fetched by their id, never searched again.
  - Libraries report how many items are still being refreshed.
- **Optional keys:** Settings → Posters and info gains TVDB (key and PIN) and OMDb (key). Both are write-only, like the TMDB key.
- **Web UI:**
  - The item page gets score chips, runtime, tagline, studio, a cast and crew row, and an admin menu (refresh, fix match, change rating).
  - New people pages.
  - Library refresh with live progress.

## Non-goals

Person biographies and full filmographies outside the owner's libraries. Trailers. Music credits. Writing metadata back to files (files are never altered).

## Capabilities

### New Capabilities
- `people`: cast and crew, people pages.

### Modified Capabilities
- `metadata`: details, scores, credits, optional TVDB and OMDb providers, refresh modes.
- `library-browsing`: item responses carry the new details and credits.
