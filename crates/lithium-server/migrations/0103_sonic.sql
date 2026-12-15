-- Sonic analysis: each song's sound, as a vector from an audio model (src/sonic.rs), quantized
-- to 8-bit. One row per song, for its newest file; a file the model can't read keeps its error.
CREATE TABLE track_sounds (
    item_id     INTEGER PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
    file_id     INTEGER NOT NULL,
    -- The model that made it: a new model makes every vector again.
    model       TEXT NOT NULL,
    vector      BLOB,
    error       TEXT,
    analyzed_at TEXT NOT NULL
);
