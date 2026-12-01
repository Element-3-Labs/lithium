## 1. Server
- [x] 1.1 Migration `0040_favorites_later.sql` (`keep_finished_in_later`), on the account and in `PATCH /me`
- [x] 1.2 `GET /playlists/builtin/{kind}` made on first ask; built-ins refuse sharing, renaming and deleting
- [x] 1.3 Finished or marked watched leaves Later (`playlists::finished` from progress and watched)
- [x] 1.4 Integration test

## 2. Web
- [x] 2.1 Built-ins store; Favorite and Later in menus and as toggles on title pages
- [x] 2.2 The Advanced setting
- [x] 2.3 e2e: ♥ a movie, find it in Favorites
