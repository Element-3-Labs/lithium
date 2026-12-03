-- Music matched on MusicBrainz whose genres come from a full lookup (its search gives none);
-- read in the background by library::genres.
ALTER TABLE items ADD COLUMN mb_genres_pending INTEGER NOT NULL DEFAULT 0;
UPDATE items SET mb_genres_pending = 1
 WHERE kind IN ('artist', 'album') AND metadata_status = 'matched'
   AND json_extract(external_ids, '$.musicbrainz') IS NOT NULL AND genres = '[]';
