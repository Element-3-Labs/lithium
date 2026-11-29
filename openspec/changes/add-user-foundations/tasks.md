# Tasks

## 1. Identity

- [x] 1.1 `identity.rs`: keypair load-or-create (0600), z-base-32 public key; health `public_key`, mDNS `key`; tests (persists, differs per dir, corrupt file errors, encoding vector)

## 2. Accounts

- [x] 2.1 Migration `0009_users_federation.sql` (rebuild with `uid`, `kind`, home fields, nullable password); `User` gains `uid`, `kind`; login only for local accounts; remote accounts can't get a password or a role change; tests (backfill keeps sessions and grants, remote rules, remote user sees only granted libraries)

## 3. Invites

- [x] 3.1 Migration `0010_invites.sql` and `api/invites.rs` (create, list, revoke; public lookup and accept at `/join/{code}`); tests (round trip, single use, expiry, revoke, non-admin 403, hashed code, validation)

## 4. Server settings and public name

- [x] 4.1 `GET/PUT /settings/server` (name, public name with status and TXT record), periodic re-check, public `GET /resolve`; tests with a stub resolver

## 5. Web UI

- [x] 5.1 Invite dialog and pending list on Users, `/join/[code]` page, setup checklist step, Settings → Server; Vitest for the link helper; e2e invites a household member

## 6. Docs and checks

- [x] 6.1 `docs/architecture/federation.md`, PRD and README updates; fmt, clippy, tests, typecheck, build, e2e
