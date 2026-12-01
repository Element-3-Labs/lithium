## Why
A playlist someone plays often should be one glance away, on Home.

## What Changes
- Each member chooses which playlists show as **rows on Home** (their own setting, per playlist): from the playlist's menu ("Show on Home" / "Remove from Home") or from Home settings.
- A row shows the playlist's first titles (smart playlists too), as each person may see them, with "Show all" opening the playlist.
- **API**: a `playlists` section in `GET /home` (each shown playlist with its first titles, `limit`/`offset` like the other rows).

## Capabilities

### Modified Capabilities
- `home-sections`: playlist rows.

## Impact
`api/home.rs`, `api/playlists.rs` (`home_rows`); web `PlaylistRows` (Home), `PlaylistHomeSettings` (Home settings), the playlist page's menu.
