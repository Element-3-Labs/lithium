# Design: add-user-foundations

The full model, including the M5 flow, lives in `docs/architecture/federation.md`. This document covers what this change builds.

## Server key

- 32 random bytes are written to `<data>/identity.key` on first start with mode 0600. Loading the key validates its length; a corrupt file is a startup error, never silently replaced, because replacing it would change the server's identity for every friend.
- The public key is shown as **z-base-32** (52 characters), the encoding iroh uses for node ids in DNS. M5 loads the same bytes as an iroh `SecretKey`.
- `iroh-base` was tried first; its 0.95 release depends on a pre-release `curve25519-dalek` that doesn't build with the current `digest`. `ed25519-dalek` 2 yields the same keys.
- The key file lives outside SQLite because it is a secret that must never end up in database dumps or backups shared for debugging. Everything else stays in SQLite.

## Accounts

- Migration `0009` rebuilds `users` (SQLite can't drop `NOT NULL` from `password_hash`). It uses the `-- no-transaction` directive so `PRAGMA foreign_keys` can be turned off around the rebuild. Without that, dropping the old table would cascade-delete sessions, grants and watch state.
- `uid` has an SQL default that generates a random UUIDv4, so existing rows are backfilled and every insert path gets one.
- `kind` is `local` or `remote`. A check constraint keeps remote rows consistent: role `user`, home fields set, no password.
- Remote accounts use the existing `library_access`, sessions (tokens) and `user_item_state`, so every access check already applies to them.

## Invites

- Code: `inv_` + 32 random bytes in base64url. Only the SHA-256 is stored, like device tokens.
- `invites(id, code_hash, created_by, role, note, expires_at, created_at, used_at, used_by)` plus `invite_libraries(invite_id, library_id)`. Deleting a library drops it from pending invites.
- Accepting runs in one transaction: it checks the invite is unused and unexpired (`UPDATE … WHERE used_at IS NULL AND expires_at > now`), creates the account, and copies the grants. A concurrent second accept finds the invite already used.
- The public lookup responds the same `404` for an unknown, expired or revoked code. A used code responds `409`, so the person knows to sign in instead.
- Abuse: accept requests count against the login throttle keyed by the code, and a code is 256 bits, so guessing is not practical.

## Public name

- `settings` rows: `public_name`, `public_name_status`, `public_name_checked_at`.
- Verification looks up the TXT records at `_lithium.<name>` and looks for `lithium=1 key=<z32>`:
  - `verified`: the record carries this server's key.
  - `mismatch`: a Lithium record with another key.
  - `missing`: no Lithium record, or the domain doesn't resolve.
- Checked when saved, when "Check again" is pressed, and every 6 hours.
- `GET /api/v1/resolve?name=` is public. It looks up the TXT record live (so it works for any Lithium server's name, not just this one) and returns the key. Lookups go through a trait so tests use a stub instead of real DNS.
- Names are validated as hostnames: lowercase letters, digits and hyphens per label, at least two labels, at most 253 characters.
