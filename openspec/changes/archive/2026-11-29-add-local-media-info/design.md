# Design: add-local-media-info

## Detection

- The scan's walk also lists image files (`jpg`, `jpeg`, `png`, `webp`) and `.nfo` files per folder; they are not media.
- For each item, `library::local::find` picks the poster, backdrop and NFO by Kodi/Jellyfin names:
  - case-insensitive;
  - the first name in the priority list wins;
  - folder-wide names (`poster.jpg`) apply to a movie only when its folder holds exactly one movie.
- Albums without a cover file use `embedded:<first track path>`.
- The result is stored on the item: `local_poster`, `local_backdrop`, `local_nfo`, `local_mtime`. `local_mtime` is the newest mtime among those files and is part of the image URL version.
- A change in `local_mtime` makes the item's metadata pending again, so a new NFO or poster is picked up.

## Serving

`items::image` looks for a local file first. Local images are never modified; resized variants are written to the server's image cache under `images/{item}/local-*`. Embedded pictures are extracted with lofty into the same cache.

## NFO

- `metadata::nfo::parse(xml) -> Nfo` uses `quick-xml`; it is tolerant and skips unknown elements. A file that is a bare URL yields an IMDb id. Files over 1 MB or unparseable XML are ignored with a warning.
- **Matching:** with an NFO, the agent uses its ids first:
  - TMDB id for movies; IMDb id through TMDB `/find`;
  - TVmaze `/lookup/shows` by TVDB, then IMDb id, for shows.
- The usual fetch fills the rest. Then NFO fields override: title (and sort title), year, overview, tagline, runtime, genres, studios.
- **Details:** NFO actors (with `tmdbid` and `thumb`), directors and writers form the first credits source. The NFO rating becomes a `tmdb` score, or `imdb` when named so.
- **Certification:** taken from `mpaa` or `certification`, with `rating_source = 'local'`, which providers treat like `manual`.
