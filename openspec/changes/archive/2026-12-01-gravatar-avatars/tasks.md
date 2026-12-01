## 1. Gravatar
- [x] 1.1 `avatar_url` falls back to the avatar route for accounts with an email (users, Home badges, requests)
- [x] 1.2 The avatar route serves the email's Gravatar (server-fetched, `d=404`, a day's cache) when there's no upload
- [x] 1.3 Unit test for the Gravatar address; checked live with an email that has a Gravatar and one that hasn't
- [x] 1.4 The photo picker offers Remove only for an uploaded photo

## 2. Trailer seek bar
- [x] 2.1 The `.player-range` styles live in `styles.css`, so the trailer player's seek bar is styled too
