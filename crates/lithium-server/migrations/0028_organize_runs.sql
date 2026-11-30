-- Reorganizing a library into its naming: a run is the previewed list of moves, replayed on apply.
CREATE TABLE organize_runs (
    id         INTEGER PRIMARY KEY,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    -- planned | applying | done | failed
    state      TEXT NOT NULL DEFAULT 'planned',
    -- Set on a run that undoes another.
    undo_of    INTEGER REFERENCES organize_runs (id) ON DELETE SET NULL,
    -- JSON list of entries: kind, from, to, root, size, mtime, status, reason.
    entries    TEXT NOT NULL,
    error      TEXT,
    created_at TEXT NOT NULL,
    applied_at TEXT
);
CREATE INDEX organize_runs_library ON organize_runs (library_id, id);
