## 1. Server
- [x] 1.1 `GET/POST /server/update`, signature check, file swap, start again in place; `update_requested` in `manager/state`; server tests

## 2. Apps and release
- [x] 2.1 Lithium Server app installs a requested update at once
- [x] 2.2 The release signs every server archive; Docker image marked
- [x] 2.3 About: Check for server updates and Update server, for admins

## 3. Website and e2e
- [x] 3.1 Apps feature page and catalog
- [x] 3.2 e2e: `apps/web/tests/e2e/server-update.mjs`; `desktop-updates.mjs` walks an update found at launch
