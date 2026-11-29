-- Accounts become federation-ready: a global uid, and local vs remote kinds.
-- SQLite cannot drop NOT NULL from password_hash, so the table is rebuilt. Migrations run with
-- foreign keys off (see db::open), so dropping the old table keeps sessions, library access
-- and watch state.

CREATE TABLE users_new (
    id              INTEGER PRIMARY KEY,
    -- Global id of the person (UUIDv4), unique across servers.
    uid             TEXT NOT NULL UNIQUE DEFAULT (
        lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
        substr(lower(hex(randomblob(2))), 2) || '-' ||
        substr('89ab', 1 + abs(random()) % 4, 1) || substr(lower(hex(randomblob(2))), 2) || '-' ||
        lower(hex(randomblob(6)))
    ),
    -- local: signs in here with a password. remote: lives on another server (home_*).
    kind            TEXT NOT NULL DEFAULT 'local' CHECK (kind IN ('local', 'remote')),
    username        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name    TEXT NOT NULL,
    password_hash   TEXT,
    role            TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'user')),
    -- Remote accounts: home server public key, the person's uid there, home server name.
    home_key        TEXT,
    home_uid        TEXT,
    home_name       TEXT,
    created_at      TEXT NOT NULL,
    advanced        INTEGER NOT NULL DEFAULT 0,
    setup_dismissed INTEGER NOT NULL DEFAULT 0,
    CHECK (
        (kind = 'local' AND password_hash IS NOT NULL AND home_key IS NULL)
        OR (kind = 'remote' AND password_hash IS NULL AND role = 'user'
            AND home_key IS NOT NULL AND home_uid IS NOT NULL AND home_name IS NOT NULL)
    )
);

INSERT INTO users_new (id, username, display_name, password_hash, role, created_at, advanced, setup_dismissed)
SELECT id, username, display_name, password_hash, role, created_at, advanced, setup_dismissed FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

-- Exactly one owner: a second insert with role 'owner' fails.
CREATE UNIQUE INDEX users_one_owner ON users (role) WHERE role = 'owner';
-- One account per remote person.
CREATE UNIQUE INDEX users_remote_identity ON users (home_key, home_uid) WHERE kind = 'remote';
