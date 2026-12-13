-- A title's trailer: the YouTube key TMDB lists for it (read with its details). A trailer file next
-- to the media is found from the folder's sidecars (`scan_dirs`), no longer taken for a copy.
ALTER TABLE items ADD COLUMN trailer_key TEXT;

-- Matched movies and shows read their details again, for their trailer.
UPDATE items SET details_status = 'pending'
WHERE kind IN ('movie', 'show') AND metadata_status = 'matched' AND details_status = 'done';

-- Every folder is listed again once, so trailer files already taken for media become sidecars.
UPDATE scan_dirs SET mtime = 0;
