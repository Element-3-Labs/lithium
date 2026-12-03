-- Pictures made ahead: an item whose artwork changed waits here until its usual sizes exist.
ALTER TABLE items ADD COLUMN images_pending INTEGER NOT NULL DEFAULT 0;
UPDATE items SET images_pending = 1
 WHERE kind != 'episode'
   AND coalesce(local_poster, poster, local_backdrop, backdrop) IS NOT NULL;
CREATE INDEX items_images_pending ON items (images_pending) WHERE images_pending != 0;
