-- A subtitle track's timing, shared by everyone: an offset (ms, positive shows cues later) and a
-- speed (a release at another frame rate). `track`: `d<subtitle id>` (downloaded), `s<file name>`
-- (next to the video), `e<stream index>` (inside it). `unmatched`: synced, but nothing lined up.
CREATE TABLE subtitle_timing (
    file_id    INTEGER NOT NULL REFERENCES media_files (id) ON DELETE CASCADE,
    track      TEXT NOT NULL,
    offset_ms  INTEGER NOT NULL DEFAULT 0,
    speed      REAL NOT NULL DEFAULT 1,
    source     TEXT NOT NULL CHECK (source IN ('synced', 'hand', 'unmatched')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (file_id, track)
);
