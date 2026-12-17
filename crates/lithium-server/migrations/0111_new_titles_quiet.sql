-- The latest scan that added to a library's waiting titles: they're told once it has been quiet.
ALTER TABLE new_titles_pending ADD COLUMN last TEXT;
