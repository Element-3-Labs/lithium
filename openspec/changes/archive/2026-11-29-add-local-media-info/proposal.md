# Proposal: add-local-media-info

## Why

Owners who used Kodi, Jellyfin, Plex or tinyMediaManager already keep artwork and info next to their media:
- `poster.jpg` and `fanart.jpg`;
- album art embedded in tracks;
- `.nfo` files with exact TMDB/IMDb/TVDB ids, titles, plots, ratings and cast.

Lithium ignores them today: it searches by title and downloads its own artwork. The owner's "Movies Duke" library alone has 1,081 tinyMediaManager NFOs and about 3,300 images.

## What Changes

- **Local artwork is read and always wins.** Movies, shows, seasons, episodes, albums and artists use posters and backdrops found next to the media, with Kodi/Jellyfin names. Albums can also use art embedded in the first track. Providers only fill gaps.
- **NFO files are read** (Kodi format, including tinyMediaManager's):
  - Their ids give exact matches without searching.
  - Their title, plot, year, tagline, runtime, certification, genres, studios, ratings and cast override provider data.
  - A certification from an NFO is never replaced by a provider.
- A changed `poster.jpg` or NFO shows up at the next scan.
- **Read-only:** nothing is ever written into media folders by this change.

## Capabilities

### New Capabilities
- `local-media-info`: local artwork, embedded album art and NFO files.
