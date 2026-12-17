-- Downloading from a linked server (src/linked/copy.rs).

-- Sharing side: whether a linked server may download the files it sees. Off until an admin says so.
ALTER TABLE server_links ADD COLUMN can_copy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invites ADD COLUMN can_copy INTEGER NOT NULL DEFAULT 0;
-- A download rather than a play.
ALTER TABLE link_plays ADD COLUMN copied INTEGER NOT NULL DEFAULT 0;

-- Receiving side: whether that server lets this one download, as last told.
ALTER TABLE links ADD COLUMN can_copy INTEGER NOT NULL DEFAULT 0;

-- A title, or all that an album, artist, season or show lacks here, being downloaded.
CREATE TABLE linked_copies (
    id         INTEGER PRIMARY KEY,
    item_id    INTEGER REFERENCES items (id) ON DELETE SET NULL,
    title      TEXT NOT NULL,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    -- waiting: its server can't be reached now.
    state      TEXT NOT NULL DEFAULT 'queued'
               CHECK (state IN ('queued', 'running', 'waiting', 'paused', 'failed', 'done')),
    error      TEXT,
    -- Off the Downloads page; kept to know what was downloaded.
    hidden     INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE linked_copy_files (
    id             INTEGER PRIMARY KEY,
    copy_id        INTEGER NOT NULL REFERENCES linked_copies (id) ON DELETE CASCADE,
    item_id        INTEGER REFERENCES items (id) ON DELETE SET NULL,
    link_id        INTEGER REFERENCES links (id) ON DELETE SET NULL,
    server_name    TEXT NOT NULL,
    remote_file_id INTEGER NOT NULL,
    size           INTEGER NOT NULL,
    received       INTEGER NOT NULL DEFAULT 0,
    -- Where it is in the library, once there.
    path           TEXT
);
CREATE INDEX linked_copy_files_copy ON linked_copy_files (copy_id);
CREATE INDEX linked_copy_files_item ON linked_copy_files (item_id);
CREATE INDEX linked_copy_files_remote ON linked_copy_files (link_id, remote_file_id);
