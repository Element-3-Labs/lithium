-- Linked servers (docs/architecture/federation.md, "Linked servers").

-- Sharing side. A link code is an invite of kind 'link', with the link's limits.
ALTER TABLE invites ADD COLUMN kind TEXT NOT NULL DEFAULT 'person' CHECK (kind IN ('person', 'link'));
ALTER TABLE invites ADD COLUMN max_streams INTEGER;
-- Bits per second.
ALTER TABLE invites ADD COLUMN max_bitrate INTEGER;

-- The account of a server linked to this one (a remote account, home_uid 'link').
CREATE TABLE server_links (
    user_id     INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    max_streams INTEGER,
    max_bitrate INTEGER,
    created_at  TEXT NOT NULL
);

-- What a linked server played here, for its activity (the newest kept).
CREATE TABLE link_plays (
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    at      TEXT NOT NULL
);
CREATE INDEX link_plays_user ON link_plays (user_id, at);

-- Linking side: servers whose libraries this one shows.
CREATE TABLE links (
    id          INTEGER PRIMARY KEY,
    server_key  TEXT NOT NULL UNIQUE,
    server_name TEXT NOT NULL,
    -- Where apps reach that server directly (https://…); streams go through this server without.
    address     TEXT,
    -- Sealed (share::secrets).
    token       TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unreachable', 'removed')),
    error       TEXT,
    -- The other server's catalog stamp at the last copy: a new one means something changed.
    stamp       TEXT,
    created_at  TEXT NOT NULL,
    checked_at  TEXT
);

-- A library the other server shares, and the library here that shows it (NULL: not shown).
CREATE TABLE link_libraries (
    id                INTEGER PRIMARY KEY,
    link_id           INTEGER NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    remote_id         INTEGER NOT NULL,
    name              TEXT NOT NULL,
    kind              TEXT NOT NULL,
    target_library_id INTEGER REFERENCES libraries (id) ON DELETE SET NULL,
    UNIQUE (link_id, remote_id)
);

-- A file of the other server, as a source of a title here. Played as file id `-id`.
CREATE TABLE linked_sources (
    id              INTEGER PRIMARY KEY,
    link_id         INTEGER NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    link_library_id INTEGER NOT NULL REFERENCES link_libraries (id) ON DELETE CASCADE,
    item_id         INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    remote_file_id  INTEGER NOT NULL,
    width           INTEGER,
    height          INTEGER,
    hdr             INTEGER NOT NULL DEFAULT 0,
    size            INTEGER NOT NULL,
    length          REAL,
    UNIQUE (link_id, remote_file_id)
);
CREATE INDEX linked_sources_item ON linked_sources (item_id);

-- A library made to show a linked server's library (no folders of its own).
ALTER TABLE libraries ADD COLUMN link_id INTEGER REFERENCES links (id) ON DELETE SET NULL;
