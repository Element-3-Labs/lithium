# Proposal: add-auth-users

## Why

The API and event stream are open to anyone on the network (see `add-server-core` risks). Every later M1 change (libraries, streaming, web UI) needs to know *who* is calling and what they may do. This change adds accounts, sign-in, device sessions and roles, and closes the API by default.

Implements PRD **FR-15** (users), **W3** (users CRUD, roles), §10 (Argon2id, revocable device tokens, rate limiting), and supports **G7** (first-run setup without plumbing).

## What Changes

- **First-run setup:** while no account exists, the server reports `needs_setup` and accepts exactly one request to create the **owner** account.
- **Sign-in:** username + password returns a **device token** (one per device/browser). Tokens are revocable and stored only as hashes. Browsers also get an HttpOnly, SameSite=Strict session cookie so the web UI and its WebSocket need no token handling.
- **Default-deny API:** every `/api/v1` endpoint requires a valid token or session cookie, except health, the OpenAPI document, setup and login. This includes `/api/v1/events`.
- **Roles:** `owner` (exactly one, cannot be removed), `admin` (manages users), `user`.
- **User management** for owner and admins: list, create, read, update (display name, role, password reset), delete. Signed-in users manage their own profile, password and devices.
- **Brute-force protection:** repeated failed sign-ins for a username are throttled.
- New API error kinds: 400 validation, 401, 403, 409 conflict, 429.

## Non-goals

- Per-library permissions, parental limits, remote bitrate caps (with libraries/streaming changes).
- Friend accounts and invites (M5).
- Profile switching with PINs, password reset by email, 2FA, OAuth/SSO.
- TLS (LAN HTTP for now; iroh brings encryption in M5).

## Capabilities

### New Capabilities
- `user-auth`: first-run owner setup, sign-in, device sessions (tokens and cookies), sign-out, device revocation, password change, API access control, sign-in throttling.
- `user-management`: roles and the rules for creating, reading, updating and deleting accounts.

### Modified Capabilities
_None._ Access rules for existing endpoints are added in `user-auth`; their behavior is otherwise unchanged.

## Impact

- **Code:** `crates/lithium-server/src/auth/` (passwords, tokens, extractor, throttle), `src/api/{setup,auth,users,me}.rs`, migration `0002_users.sql`, `ApiError` variants.
- **Dependencies:** argon2, sha2, base64, rand.
- **API:** `/api/v1/events` now requires authentication. No released client depends on it yet.
