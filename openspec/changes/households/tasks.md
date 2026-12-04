# Tasks

## 1. Server: households, people and tokens

- [x] 1.1 Migration 0055: `users.household_id`, `users.person_uid` (unique together), `households` (master copy), `household_tokens`, `household_libraries`; verified by `cargo nextest run -E 'test(/^household::/)'` creating them.
- [x] 1.2 `POST /household/link`, `POST /household/installs`, and the household token extractor (manage vs install scope); tests: owner/admin only, install token refused where manage is needed and as a session.
- [x] 1.3 `GET /household/people`, `PUT`/`DELETE /household/people/{uid}` (create, adopt, role, age, PIN, libraries within the grant, one owner); tests: adoption keeps `user_item_state`, libraries outside the grant give 400, a kid sees only their library.
- [x] 1.4 `POST /household/people/{uid}/session` with PIN or password, throttled; tests: wrong PIN 401, 10 failures 429, owner needs the password.
- [x] 1.5 `GET`/`PUT /household/config` with `If-Match` (409), `household.changed` event, health `household` id; tests: conflict, a friend's account and another household get 403/404.
- [x] 1.6 `/profiles` and `/auth/switch` limited to the caller's household; test: two households on one server don't see each other. Regenerate the API client (`pnpm generate:api`); full server checks pass.

## 2. Install: the household in the web and desktop app

- [x] 2.1 `lib/household.ts`: local copy, create, encrypt/decrypt (household key, password-wrapped vault), sync from the master (start, `household.changed`, every 5 min), conflict retry; unit tests for the vault round trip and the retry.
- [ ] 2.2 Pushing person changes to every server with a pending queue and retry; `servers.ts` takes its list and per-person tokens from the household; switching person switches every server; unit tests.
- [x] 2.3 Device state per person: offline progress queue, remember, queue; unit test that a queued play is sent as its own person.
- [ ] 2.4 "Who's watching?" across the household (PIN pad, password for owner/admins); first run: create a household (adopting the master server's accounts) or set up from a master found nearby; e2e `tests/e2e/household.mjs` (Chrome, WebKit).
- [ ] 2.5 Settings → Household: people (name, photo, PIN, role, kids age), servers (add, master), person × server libraries; e2e covers a kid limited to one library on two servers; `/impeccable audit`.

## 3. Friends' servers shared with a household

- [ ] 3.1 Household invites (`InviteDialog` "Share with a household", redeem from Household → Servers) granting a library subset; people listed on the friend's server as "name · household", revocable; tests on the server and e2e.
