-- Agents (Claude Code, Codex, Cursor…) sign in through the browser (OAuth 2.1 for MCP).
-- A client registers itself (RFC 7591); a sign-in waits for the person's choice as a request,
-- then gives a one-time code the client exchanges for an API token (a `sessions` row).
CREATE TABLE oauth_clients (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    -- JSON array of the redirect URIs it registered.
    redirect_uris TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    -- When a token was last given to it; null: never (such clients are dropped after a day).
    used_at       TEXT
);

CREATE TABLE oauth_requests (
    id             TEXT PRIMARY KEY,
    client_id      TEXT NOT NULL REFERENCES oauth_clients (id) ON DELETE CASCADE,
    redirect_uri   TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    state          TEXT,
    created_at     TEXT NOT NULL
);

CREATE TABLE oauth_codes (
    code_hash      TEXT PRIMARY KEY,
    client_id      TEXT NOT NULL REFERENCES oauth_clients (id) ON DELETE CASCADE,
    redirect_uri   TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    user_id        INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    scope          TEXT NOT NULL CHECK (scope IN ('read', 'control', 'manage', 'full')),
    expires_days   INTEGER,
    created_at     TEXT NOT NULL
);
