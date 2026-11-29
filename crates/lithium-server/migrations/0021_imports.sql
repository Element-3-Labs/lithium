-- Files Lithium imported into libraries from downloads (see acquire/import.rs). Only these may ever be
-- removed by Lithium, and only while their size and modification time are unchanged.
CREATE TABLE imported_files (
    path        TEXT PRIMARY KEY,
    library_id  INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    -- Not a foreign key: download rows are removed when the owner removes a download.
    download_id INTEGER,
    wanted_id   INTEGER REFERENCES wanted (id) ON DELETE SET NULL,
    season      INTEGER,
    episode     INTEGER,
    size        INTEGER NOT NULL,
    -- Seconds since the epoch.
    mtime       INTEGER NOT NULL,
    imported_at TEXT NOT NULL
);

ALTER TABLE downloads ADD COLUMN imported_at TEXT;
ALTER TABLE downloads ADD COLUMN import_error TEXT;

-- Name imported files with the templates (Settings → Downloads); off keeps release names.
ALTER TABLE libraries ADD COLUMN rename_imports INTEGER NOT NULL DEFAULT 0;
-- Delete the older version after an upgrade, only when Lithium imported it and it is unchanged.
ALTER TABLE libraries ADD COLUMN replace_upgrades INTEGER NOT NULL DEFAULT 0;
