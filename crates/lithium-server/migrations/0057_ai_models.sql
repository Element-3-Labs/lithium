-- AI models an admin set up (their key sealed); one may help matching (settings: matching_ai_model).
CREATE TABLE ai_models (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    model TEXT NOT NULL,
    api_key TEXT,
    created_at TEXT NOT NULL
);
-- The model last asked about this item's files, so it isn't asked twice.
ALTER TABLE items ADD COLUMN ai_tried INTEGER;
