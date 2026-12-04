-- Queued only to be judged against the provider's other candidates ("Look for wrong matches"):
-- its info is current, so it isn't fetched again.
ALTER TABLE items ADD COLUMN match_check INTEGER NOT NULL DEFAULT 0;
