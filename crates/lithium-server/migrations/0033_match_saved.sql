-- Where a match an admin fixed or confirmed is saved next to the media (an NFO path), so it
-- survives renamed folders, a re-added library and a lost database. Null: on this server only.
ALTER TABLE items ADD COLUMN match_saved_to TEXT;
