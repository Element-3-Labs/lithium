## Why

Only downloads grabbed for a Wanted entry are imported, into that entry's library. Downloads added by hand are never imported, so they never reach a library:
- a magnet or `.torrent` link;
- Grab in a search.

The owner wants to choose, for every download, the library its files go to, named with that library's templates. The goal is a library that stays organised on disk.

## What Changes

- **A destination for every download:**
  - `POST /api/v1/downloads` takes `library_id` and `title {kind, provider_id}` (a TMDB movie or TVmaze show), plus `season`/`episodes` for shows.
  - Lithium links the download to that title's Wanted entry. When there is no entry, it creates one set to "Don't monitor", so it never searches or grabs by itself.
  - The download remembers its library, so a wanted title can also be downloaded into another library.
- **`PUT /api/v1/downloads/{id}/destination`** sets or changes the destination before the files are imported; `null` means "don't import". A finished download is imported at once.
- **`GET /api/v1/releases/identify?name=`** guesses the title from a release name: it parses the title, year, season and episodes, then searches TMDB or TVmaze. It returns ranked matches.
- **Changing a Wanted entry's library:** `PATCH /api/v1/wanted/{id}` accepts `library_id`. New downloads go there; imported files stay where they are.
- A movie needs a movies library and a show a shows library (`400` otherwise).
- **UI:**
  - an "Add to a library" dialog: library, the guessed title (changeable), season and episodes, and where the file will go. It opens from Grab in searches and from adding a magnet or `.torrent`;
  - "Choose library…" on downloads that have none;
  - each download shows where it goes;
  - the Wanted page lets you change the library.

## Capabilities

### New Capabilities

### Modified Capabilities
- `downloads`: every download can have a destination library and title.
- `monitoring`: changing a Wanted entry's library; "Don't monitor" entries created by downloads.

## Impact

- **Migration** `0026_download_destination.sql`: a new `downloads.library_id` column.
- **Server:**
  - `api/downloads.rs`: add, destination, identify;
  - `api/wanted.rs`: entry creation is shared; `library_id` in the update;
  - `acquire/torrents.rs`;
  - `acquire/import.rs`: the download's library wins.
- **UI:**
  - `components/DownloadDestinationDialog.vue` (new);
  - `pages/downloads.vue`, `pages/settings/indexers.vue`, `pages/wanted/[id].vue`.
