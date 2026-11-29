-- Artwork stored before compression existed is kept as originals; bring it to the library's
-- quality (85 by default) in the background.
UPDATE items SET artwork_pending = 1
WHERE (poster IS NOT NULL OR backdrop IS NOT NULL) AND artwork_quality IS NULL
  AND (SELECT artwork_quality FROM libraries WHERE id = items.library_id) IS NOT NULL;
