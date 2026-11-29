ALTER TABLE items ADD COLUMN overview TEXT;
-- JSON array of genre names.
ALTER TABLE items ADD COLUMN genres TEXT NOT NULL DEFAULT '[]';
-- JSON object: provider name -> id (tmdb, imdb, tvmaze, thetvdb, musicbrainz).
ALTER TABLE items ADD COLUMN external_ids TEXT NOT NULL DEFAULT '{}';
ALTER TABLE items ADD COLUMN air_date TEXT;
-- File names under <data dir>/images/<item id>/.
ALTER TABLE items ADD COLUMN poster TEXT;
ALTER TABLE items ADD COLUMN backdrop TEXT;
-- pending | matched | unmatched | failed | none
ALTER TABLE items ADD COLUMN metadata_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE items ADD COLUMN metadata_updated_at TEXT;
-- Id of the entry at the provider that matched this item.
ALTER TABLE items ADD COLUMN provider_id TEXT;

UPDATE items SET metadata_status = 'none' WHERE kind IN ('track', 'video');
CREATE INDEX items_metadata_work ON items (metadata_status, kind);

CREATE TABLE settings (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
);
