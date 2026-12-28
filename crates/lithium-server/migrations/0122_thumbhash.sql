-- ThumbHash (base64url) of an item's poster and backdrop: what the apps draw until the picture has
-- loaded. Made with the pictures made ahead, or when a picture is first served.
ALTER TABLE items ADD COLUMN poster_hash TEXT;
ALTER TABLE items ADD COLUMN backdrop_hash TEXT;

-- A picture that changes, whatever changes it, loses its hash.
CREATE TRIGGER items_poster_changed AFTER UPDATE OF local_poster, poster, poster_remote, link_poster, local_mtime ON items
WHEN OLD.poster_hash IS NOT NULL
 AND (NEW.local_poster IS NOT OLD.local_poster OR NEW.poster IS NOT OLD.poster OR NEW.poster_remote IS NOT OLD.poster_remote
      OR NEW.link_poster IS NOT OLD.link_poster OR NEW.local_mtime IS NOT OLD.local_mtime)
BEGIN
    UPDATE items SET poster_hash = NULL WHERE id = NEW.id;
END;
CREATE TRIGGER items_backdrop_changed AFTER UPDATE OF local_backdrop, backdrop, backdrop_remote, link_backdrop, local_mtime ON items
WHEN OLD.backdrop_hash IS NOT NULL
 AND (NEW.local_backdrop IS NOT OLD.local_backdrop OR NEW.backdrop IS NOT OLD.backdrop OR NEW.backdrop_remote IS NOT OLD.backdrop_remote
      OR NEW.link_backdrop IS NOT OLD.link_backdrop OR NEW.local_mtime IS NOT OLD.local_mtime)
BEGIN
    UPDATE items SET backdrop_hash = NULL WHERE id = NEW.id;
END;
-- An episode's or a clip's picture is a frame of its newest file.
CREATE TRIGGER media_files_frame_changed AFTER INSERT ON media_files
BEGIN
    UPDATE items SET poster_hash = NULL WHERE id = NEW.item_id AND kind IN ('episode', 'video') AND poster_hash IS NOT NULL;
END;

-- The pictures stored already get theirs in the background.
UPDATE items SET images_pending = 1
 WHERE kind != 'episode'
   AND coalesce(local_poster, poster, local_backdrop, backdrop) IS NOT NULL;
