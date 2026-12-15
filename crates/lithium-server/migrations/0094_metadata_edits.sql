-- Fields an admin edited by hand (a JSON list of names: title, sort_title, year, air_date,
-- overview, tagline, genres, studios); refreshes leave them alone.
ALTER TABLE items ADD COLUMN locked TEXT NOT NULL DEFAULT '[]';
-- Tags (labels) admins give titles; no provider sets them.
ALTER TABLE items ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
