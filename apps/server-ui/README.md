# server-ui

The Lithium server web UI: setup wizard, libraries, users, settings, and simple browsing and playback. A Nuxt 4 single-page app (Tailwind CSS v4, shadcn-vue), built to static files that `lithium-server` serves.

## Develop

```sh
cargo run -p lithium-server -- --data-dir /tmp/lithium-dev   # API on :8730
pnpm --filter server-ui dev                                   # UI on :3000, /api proxied to :8730
```

Set `LITHIUM_URL` to proxy to another server.

## Build and serve

```sh
pnpm --filter server-ui build
cargo run -p lithium-server -- --ui-dir apps/server-ui/.output/public
```

Open http://localhost:8730.

## Test

```sh
pnpm --filter server-ui typecheck
pnpm --filter server-ui test        # unit tests (Vitest)
```

End-to-end smoke test, against a running server with a **blank** data directory and this build (uses your installed Google Chrome; looks up real TVmaze/MusicBrainz artwork):

```sh
LITHIUM_URL=http://localhost:8730 MEDIA_DIR=/path/with/tv,music,movies OUT_DIR=/tmp/shots pnpm --filter server-ui e2e
```

`MEDIA_DIR` needs `tv/<Show>/Season 1/<Show> S01E01.mp4`, `music/<Artist>/<Album>/01 - <Title>.mp3` and `movies/<Title> (Year).mp4`.

## Notes

- API types come from `@lithium/api-client`, generated from the server (`pnpm generate:api`). CI fails when they drift.
- TV: add `?tv=1` once for the 10-foot scale; arrow keys move focus everywhere, Escape goes back.
- The UI follows the artwork: item pages and the focused poster tint the page from the palette the server derives from posters.
