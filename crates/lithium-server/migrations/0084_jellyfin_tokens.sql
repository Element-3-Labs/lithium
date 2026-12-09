-- Jellyfin API (src/jellyfin): access tokens music apps get by signing in with the person's
-- music app password (subsonic_passwords). Only a hash of each token is kept; remaking or
-- turning off the password deletes them all.
CREATE TABLE jellyfin_tokens (
    token_hash   TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    device_id    TEXT NOT NULL,
    device_name  TEXT NOT NULL,
    client       TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    last_used_at TEXT
);

CREATE INDEX jellyfin_tokens_user ON jellyfin_tokens (user_id);
