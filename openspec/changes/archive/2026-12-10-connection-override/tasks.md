## 1. Server

- [x] 1.1 `sync::forget_states`, `forget_favorites`, `forget_playlist`: erase with removal stamps
- [x] 1.2 `connections/override_.rs`: `plan`, `erase` (one transaction), `replace_arr`, the database copy under `before-override/` (3 kept)
- [x] 1.3 `Syncer`: slots that know an override; `AppConnection.overriding`; `record` shared
- [x] 1.4 `GET`/`POST /integrations/{id}/override` (admins; 400 on a wrong name, 409 while running); regenerate the API client
- [x] 1.5 Tests in `tests/it/connections.rs`: Plex, Jellyfin, Sonarr overrides; requests (400, 409, 403); stamps; database copies

## 2. Web

- [x] 2.1 `components/connections/OverrideDialog.tsx` and "Override with {app}…" in each card's actions; "Overriding now…" status
- [x] 2.2 e2e: `apps/web/tests/e2e/music-imports.mjs` (Jellyfin override brings a removed favorite back) and `server-settings.mjs` (Cancel changes nothing)

## 3. Docs

- [x] 3.1 `apps/site/src/content/docs/connections.md`: "Replace Lithium's data with the service's"
