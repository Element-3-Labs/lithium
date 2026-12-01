-- Folders seen by the last scan: their date, and the artwork and .nfo files in them. Later scans
-- only list folders whose date changed (a folder's date moves when a file is added, removed or
-- renamed in it); a deep scan, daily, also checks files edited in place.
CREATE TABLE scan_dirs (
    folder_id INTEGER NOT NULL REFERENCES library_folders(id) ON DELETE CASCADE,
    path      TEXT NOT NULL,
    -- Modification time in nanoseconds since the epoch.
    mtime     INTEGER NOT NULL,
    -- JSON [[path, modified unix seconds], ...]
    sidecars  TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (folder_id, path)
);
ALTER TABLE libraries ADD COLUMN last_deep_scan_at TEXT;
