-- The Activity log: sign-ins and what people changed on the server, kept 90 days (plays come
-- from `plays`).
CREATE TABLE activity_log (
    id       INTEGER PRIMARY KEY,
    at       TEXT NOT NULL,
    -- NULL once the account is deleted, or for a failed sign-in with an unknown name.
    user_id  INTEGER REFERENCES users (id) ON DELETE SET NULL,
    -- Kept when the account goes; the name tried for a failed sign-in.
    username TEXT NOT NULL,
    -- sign_in, settings, people, libraries, downloads, requests (see `audit::Kind`).
    kind     TEXT NOT NULL,
    text     TEXT NOT NULL,
    -- What it was done to, by name (a user, a library, a title), or the device signed in on.
    target   TEXT
);
CREATE INDEX activity_log_at ON activity_log (at);
