-- How sure an automatic match is (metadata::scoring), why it might be wrong, and the best other
-- candidate, so doubtful matches can be listed and fixed in one click.
ALTER TABLE items ADD COLUMN match_confidence INTEGER;
-- JSON list of plain-language reasons; '[]' when nothing counts against the match.
ALTER TABLE items ADD COLUMN match_notes TEXT;
-- JSON {provider_id, title, year, poster_url} of the runner-up, when worth offering.
ALTER TABLE items ADD COLUMN match_alternative TEXT;
-- 1 once an admin confirmed or chose the match by hand.
ALTER TABLE items ADD COLUMN match_checked INTEGER NOT NULL DEFAULT 0;
