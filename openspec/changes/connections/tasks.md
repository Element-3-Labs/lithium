# Tasks

## 1. Server: connections
- [x] 1.1 Migration 0048 and connection CRUD (sealed secrets, admin only, test), with tests
- [x] 1.2 Scheduler (hourly, Sync now, last result), with a test

## 2. Server: *arr apps
- [x] 2.1 Radarr, Sonarr (seasons), Lidarr into wanted, profiles by name, search on add; stub-server tests

## 3. Server: Plex
- [x] 3.1 PIN sign-in, Home users and mapping
- [x] 3.2 Matcher (pure, unit-tested)
- [x] 3.3 Watched and positions (newer wins), history, ratings; stub-server tests
- [x] 3.4 Playlists and collections; tests
- [x] 3.5 Choose the playlists and collections to copy (none on a new connection; all on older ones); test

## 4. Web
- [x] 4.1 Server settings → Connections page (cards, Plex sign-in, people mapping, options, results)
- [x] 4.3 One closed card per app (icon, name, status), two columns; Plex's playlist choice
- [ ] 4.2 e2e against stub servers

## 5. Checks
- [ ] 5.1 Full checks; Claudy redeploy; the user tries with their real apps
