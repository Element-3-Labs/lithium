-- API tokens get a `manage` level (see auth::Scope). SQLite can't change a CHECK, so `sessions`
-- is rebuilt; migrations run with foreign keys off (see db::open), so notification channels that
-- point at a session keep their rows.
CREATE TABLE sessions_new (
    id           INTEGER PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'device' CHECK (kind IN ('device', 'api')),
    scope        TEXT CHECK (scope IN ('read', 'control', 'manage', 'full')),
    expires_at   TEXT
);
INSERT INTO sessions_new (id, user_id, name, token_hash, created_at, last_used_at, kind, scope, expires_at)
SELECT id, user_id, name, token_hash, created_at, last_used_at, kind, scope, expires_at FROM sessions;
DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;
CREATE INDEX sessions_user_id ON sessions (user_id);
