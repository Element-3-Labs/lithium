-- Where a download stands in line when only a few run at once (lower first; NULL: by id).
ALTER TABLE downloads ADD COLUMN queue_position INTEGER;
