# Design: add-auth-users

## Context

Builds on `server-core`: one crate, `AppState`, `utoipa-axum` routers, `ApiError` problem details, SQLite with sqlx runtime queries. Every new route must keep appearing in the OpenAPI document.

## Goals / Non-Goals

**Goals:** default-deny by construction (a new route is private unless placed in the public router); one auth path for apps (bearer) and the web UI (cookie); no secrets at rest except Argon2 hashes and token hashes.

**Non-Goals:** sessions with expiry dates (devices like TVs stay signed in until revoked), distributed rate limiting.

## Decisions

### D1. Two routers: public and protected
`api::router()` builds a `public` OpenApiRouter (health, openapi, setup, login) and a `protected` one wrapped in `middleware::from_fn_with_state(require_auth)`. The middleware resolves the session and inserts `CurrentUser` into request extensions, or returns `401`. Handlers take `CurrentUser` as an extractor (reads the extension). Role checks are a method: `user.require_admin()?`.
*Alternative:* extractor only (no middleware). A handler that forgets the extractor would be public; rejected.

### D2. Tokens
32 random bytes, base64url (no padding), prefixed `lit_` so leaked tokens are recognizable. The DB stores `SHA-256(token)` (hex). Tokens are high-entropy, so a fast hash is sufficient and lookups stay indexed. Lookup: `SELECT … FROM sessions JOIN users … WHERE token_hash = ?`. `last_used_at` is updated only when older than 5 minutes, to avoid a write per request.

### D3. Cookie
`lithium_session=<token>; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`. No `Secure` flag: LAN HTTP is the norm until M5. CSRF: SameSite=Strict plus JSON-only bodies (axum `Json` rejects non-JSON content types, which a cross-site form cannot send without a CORS preflight; the server sends no CORS headers). Bearer header wins when both are present. Logout sends the cookie with `Max-Age=0`.

### D4. Passwords
`argon2` crate, Argon2id with the crate's default parameters (OWASP-compliant), random salt, PHC string stored. Hashing and verification run in `tokio::task::spawn_blocking`. Unknown usernames verify against a fixed dummy hash, so timing does not reveal which usernames exist.

### D5. Schema (`0002_users.sql`)
```sql
users(id INTEGER PK, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','admin','user')),
      created_at TEXT NOT NULL)
CREATE UNIQUE INDEX one_owner ON users(role) WHERE role = 'owner';
sessions(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
         name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at TEXT, last_used_at TEXT)
```
The partial unique index enforces "exactly one owner" in the database, which also makes concurrent setup safe: the second insert fails and maps to `409`. Setup additionally checks `NOT EXISTS (SELECT 1 FROM users)` in the same `INSERT … SELECT`, so it never creates a second account.

### D6. Throttling
In-memory `Mutex<HashMap<String, (count, window_start)>>` keyed by lowercase username, in `AppState`. 10 failures per 15-minute window → `429` with `Retry-After` (seconds left). Success removes the entry. Entries older than the window are dropped on access. It resets on restart; acceptable for a single-node home server.
*Alternative:* per-IP limiting. Needs connection info and gets fooled by proxies; per-username is enough to stop guessing one account.

### D7. Errors
`ApiError` gains `BadRequest(String)`, `Unauthorized`, `Forbidden`, `Conflict(String)`, `TooManyRequests { retry_after: u64 }`. Validation messages name the field (e.g. "password must be 8 to 1024 characters").

### D8. API shape
| Method | Path | Access |
|---|---|---|
| GET/POST | `/setup` | public |
| POST | `/auth/login` | public |
| POST | `/auth/logout` | signed in |
| GET/PATCH | `/me` | signed in |
| PUT | `/me/password` | signed in |
| GET | `/me/devices`, DELETE `/me/devices/{id}` | signed in |
| GET/POST | `/users` | admin+ |
| GET/PATCH/DELETE | `/users/{id}` | admin+ (owner rules in spec) |

User IDs are integers in the API. They are not secrets, and all access is checked.

## Risks / Trade-offs

- [Cookie without `Secure` on plain HTTP can be sniffed on the LAN] → Same exposure as the bearer token over HTTP. M5 (iroh) encrypts remote traffic; TLS for LAN is a later option.
- [Per-username throttling lets an attacker lock a user out for 15 min] → Acceptable for a home server; the owner can still sign in with their own account. Revisit with per-IP limits if needed.
- [Long-lived tokens] → Revocable per device, listed in the UI, and revoked on password change.
