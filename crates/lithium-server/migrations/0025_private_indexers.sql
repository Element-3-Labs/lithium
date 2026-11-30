-- Private trackers: credentials besides the API key (write-only through the API), and seeding rules.
ALTER TABLE indexers ADD COLUMN username TEXT;
ALTER TABLE indexers ADD COLUMN password TEXT;
-- A Cookie header value, sent only to the indexer's host.
ALTER TABLE indexers ADD COLUMN cookie TEXT;
-- NULL uses the global setting; when either is set, downloads seed until both are met.
ALTER TABLE indexers ADD COLUMN seed_ratio REAL;
ALTER TABLE indexers ADD COLUMN seed_minutes INTEGER;
