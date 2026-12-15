-- A title, season or episode here only through a linked server takes its info and artwork from it
-- (metadata_status 'linked'): the linked server's item behind it.
ALTER TABLE items ADD COLUMN link_id INTEGER REFERENCES links (id) ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN link_remote_id INTEGER;
-- The linked server's metadata_updated_at at the last copy: a new one means its info changed.
ALTER TABLE items ADD COLUMN link_updated TEXT;
-- Whether the linked server has a poster / backdrop for it.
ALTER TABLE items ADD COLUMN link_poster INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN link_backdrop INTEGER NOT NULL DEFAULT 0;

-- Titles copied from a link with no files of their own stop waiting for a match here; the next
-- copy (a full one: the stamps are dropped) fills their link columns.
UPDATE items SET metadata_status = 'linked'
WHERE parent_id IS NULL AND kind IN ('movie', 'show') AND metadata_status = 'pending'
  AND library_id IN (SELECT target_library_id FROM link_libraries)
  AND NOT EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = items.id)
  AND NOT EXISTS (SELECT 1 FROM items s JOIN items e ON e.parent_id = s.id
                  JOIN media_files f ON f.item_id = e.id WHERE s.parent_id = items.id);
UPDATE links SET stamp = NULL;
