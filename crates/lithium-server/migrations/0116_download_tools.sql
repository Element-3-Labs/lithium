-- A download's own choices on the Downloads page: run past the queue limit (start_now), its own
-- speed caps in KB/s (null: none) and its own sharing goal (null: its indexer's, else the settings').
ALTER TABLE downloads ADD COLUMN start_now INTEGER NOT NULL DEFAULT 0;
ALTER TABLE downloads ADD COLUMN download_limit INTEGER;
ALTER TABLE downloads ADD COLUMN upload_limit INTEGER;
ALTER TABLE downloads ADD COLUMN seed_ratio REAL;
ALTER TABLE downloads ADD COLUMN seed_minutes INTEGER;
