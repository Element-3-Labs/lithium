-- Artwork and NFO files found next to the media (read-only). Paths are absolute;
-- `embedded:<track path>` points at album art inside a track.
ALTER TABLE items ADD COLUMN local_poster TEXT;
ALTER TABLE items ADD COLUMN local_backdrop TEXT;
ALTER TABLE items ADD COLUMN local_nfo TEXT;
-- Newest modified time (unix seconds) of the files above; versions image URLs.
ALTER TABLE items ADD COLUMN local_mtime INTEGER NOT NULL DEFAULT 0;
