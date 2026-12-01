-- Playlists: a person's own collections of media on this server, shareable with others by role.
CREATE TABLE playlists (
    id            INTEGER PRIMARY KEY,
    owner_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    description   TEXT,
    -- `manual`: a list people add to; `smart`: filled by `rules`; `favorites`/`later`: built in.
    kind          TEXT NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'smart', 'favorites', 'later')),
    -- JSON array of the kinds it accepts ('music', 'movie', 'episode', 'video'); NULL accepts any.
    allowed_kinds TEXT,
    -- Smart playlists: what fills them (JSON).
    rules         TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
-- One Favorites and one Later per person.
CREATE UNIQUE INDEX playlists_builtin ON playlists (owner_id, kind) WHERE kind IN ('favorites', 'later');

CREATE TABLE playlist_items (
    id          INTEGER PRIMARY KEY,
    playlist_id INTEGER NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
    item_id     INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    added_by    INTEGER REFERENCES users (id) ON DELETE SET NULL,
    added_at    TEXT NOT NULL,
    UNIQUE (playlist_id, item_id)
);
CREATE INDEX playlist_items_order ON playlist_items (playlist_id, position);

-- Who has a playlist, and how far they may change it; the owner has a row too (role `owner`),
-- holding their own sidebar, Home and seen settings.
CREATE TABLE playlist_members (
    playlist_id INTEGER NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('owner', 'view', 'add', 'edit', 'manage')),
    pinned      INTEGER NOT NULL DEFAULT 1,
    on_home     INTEGER NOT NULL DEFAULT 0,
    -- When they last opened it: what others added since counts as new.
    seen_at     TEXT,
    PRIMARY KEY (playlist_id, user_id)
);
CREATE INDEX playlist_members_user ON playlist_members (user_id);
