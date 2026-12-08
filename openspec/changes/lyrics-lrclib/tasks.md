## 1. Server

- [x] 1.1 `ProviderUrls::lrclib_api` (default `https://lrclib.net/api`, `LITHIUM_LRCLIB_URL` overrides it); tests building `ProviderUrls` updated
- [x] 1.2 `library/lyrics.rs`: LRCLIB lookup (`/get`, then `/search` within 3 s), choosing synced over plain; read also the data-folder copy; unit tests
- [x] 1.3 `POST /items/{id}/lyrics`: own lyrics first, else LRCLIB, stored per the library's artwork storage (beside via `write_ours`, else the data folder; none: not kept); 404/502
- [x] 1.4 `tests/it/lyrics.rs`: beside, data folder, not found, own lyrics win (fake LRCLIB)
- [x] 1.5 Regenerate `api-client`

## 2. Web

- [x] 2.1 Lyrics icon button for every library song; the panel fetches missing lyrics ("Looking for lyrics…", none found, failed)
- [x] 2.2 e2e: `now-playing.mjs` opens Lyrics on a song without any and sees the downloaded lines; `run.mjs` serves a fake LRCLIB to every server

## 3. Docs

- [x] 3.1 Site Music page and PRD
