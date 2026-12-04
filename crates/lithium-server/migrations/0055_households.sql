-- Households: the people who share Lithium installs, each with their own account here.

-- A person of a household on this server: their uid in the household. An existing account can
-- be adopted (it keeps its history), or one is created for them.
ALTER TABLE users ADD COLUMN household_id TEXT;
ALTER TABLE users ADD COLUMN person_uid TEXT;
CREATE UNIQUE INDEX users_household_person ON users (household_id, person_uid)
    WHERE household_id IS NOT NULL;

-- Households linked to this server, and the household's config when this is its master server:
-- an opaque body the installs encrypt, with a version for concurrent writes.
CREATE TABLE households (
    id          TEXT PRIMARY KEY,
    created_at  TEXT NOT NULL,
    config      TEXT,
    version     INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT
);

-- manage: people and access. install: list people, open a person's session. A manage token
-- belongs to the owner or admin who linked it: it also opens their own session.
CREATE TABLE household_tokens (
    id            INTEGER PRIMARY KEY,
    household_id  TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    user_id       INTEGER REFERENCES users (id) ON DELETE CASCADE,
    scope         TEXT NOT NULL CHECK (scope IN ('manage', 'install')),
    name          TEXT NOT NULL,
    token_hash    TEXT NOT NULL UNIQUE,
    created_at    TEXT NOT NULL,
    last_used_at  TEXT
);
