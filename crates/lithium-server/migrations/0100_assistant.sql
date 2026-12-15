-- The assistant: people's own models, which server models everyone may use, each person's choice,
-- and "Previously on" recaps already written.
ALTER TABLE ai_models ADD COLUMN owner_id INTEGER REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE ai_models ADD COLUMN for_everyone INTEGER NOT NULL DEFAULT 0;
-- Whether the model can call tools (the assistant needs it), as its last test found; NULL: untested.
ALTER TABLE ai_models ADD COLUMN tools_ok INTEGER;
ALTER TABLE users ADD COLUMN assistant_model INTEGER REFERENCES ai_models (id) ON DELETE SET NULL;
CREATE TABLE assistant_recaps (
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- The next episode to watch: the recap covers what comes before it.
    item_id    INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    language   TEXT NOT NULL,
    recap      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, item_id, language)
);
