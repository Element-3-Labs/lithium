## 1. Per-library switch
- [x] 1.1 Migration `0043_library_downloads.sql`: `libraries.allow_downloads`, default on; read and set through the library API, and a checkbox in the library dialog
- [x] 1.2 The download link is refused (403) when the item's library doesn't allow downloads
- [x] 1.3 Items carry `can_download` (server switch, the person's permission, the library); the item menu, palette, title page and its rows use it
- [x] 1.4 Tests: server (on by default, off refuses with `can_download` false, admins too, the server switch), vitest for the menu, and the e2e step with the library turned off
