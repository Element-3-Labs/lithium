CREATE TABLE libraries (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('movies', 'shows', 'music', 'other')),
    created_at      TEXT NOT NULL,
    last_scan_at    TEXT,
    last_scan_error TEXT
);

CREATE TABLE library_folders (
    id         INTEGER PRIMARY KEY,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    path       TEXT NOT NULL,
    UNIQUE (library_id, path)
);

-- Users (role 'user') granted access to a library. Owner and admins see every library.
CREATE TABLE library_access (
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    PRIMARY KEY (library_id, user_id)
);

-- Every indexed thing: movie, show, season, episode, artist, album, track, video.
CREATE TABLE items (
    id           INTEGER PRIMARY KEY,
    library_id   INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    parent_id    INTEGER REFERENCES items (id) ON DELETE CASCADE,
    kind         TEXT NOT NULL,
    title        TEXT NOT NULL,
    sort_title   TEXT NOT NULL,
    -- How a rescan finds the same item again (see library/parse.rs).
    match_key    TEXT NOT NULL,
    year         INTEGER,
    index_number INTEGER,
    added_at     TEXT NOT NULL
);

-- coalesce: SQLite treats NULL parent ids as distinct in plain UNIQUE constraints.
CREATE UNIQUE INDEX items_identity ON items (library_id, coalesce(parent_id, 0), kind, match_key);
CREATE INDEX items_parent ON items (parent_id);
CREATE INDEX items_library_top ON items (library_id, sort_title) WHERE parent_id IS NULL;

CREATE TABLE media_files (
    id          INTEGER PRIMARY KEY,
    item_id     INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    library_id  INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    folder_id   INTEGER NOT NULL REFERENCES library_folders (id) ON DELETE CASCADE,
    path        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    modified_at INTEGER NOT NULL,
    added_at    TEXT NOT NULL,
    UNIQUE (library_id, path)
);

CREATE INDEX media_files_item ON media_files (item_id);
