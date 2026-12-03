-- A person's equalizer (JSON: on/off, the preset, custom curves, rules by music style); null: off.
ALTER TABLE users ADD COLUMN equalizer TEXT;
-- Tracks whose genre tag hasn't been read yet (read in the background; new tracks too).
ALTER TABLE items ADD COLUMN genre_pending INTEGER NOT NULL DEFAULT 0;
UPDATE items SET genre_pending = 1 WHERE kind = 'track';
