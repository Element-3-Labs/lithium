-- Collections of a library's titles: box sets made from TMDB (`auto`), ones admins fill by hand
-- (`manual`), and ones filled by rules (`smart`, the smart playlists' rules).
CREATE TABLE collections (
    id         INTEGER PRIMARY KEY,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    summary    TEXT,
    kind       TEXT NOT NULL CHECK (kind IN ('auto', 'manual', 'smart')),
    -- Box sets: TMDB's collection id.
    tmdb_id    TEXT,
    -- Smart collections: what fills them (JSON).
    rules      TEXT,
    created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX collections_tmdb ON collections (library_id, tmdb_id) WHERE tmdb_id IS NOT NULL;
CREATE INDEX collections_library ON collections (library_id);

-- Titles of box sets and manual collections (smart ones are worked out as they're read).
CREATE TABLE collection_items (
    collection_id INTEGER NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    item_id       INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    position      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (collection_id, item_id)
);
CREATE INDEX collection_items_item ON collection_items (item_id);
