-- A streaming library's indexers: a JSON array of indexer ids; NULL searches every enabled one.
ALTER TABLE libraries ADD COLUMN indexer_ids TEXT;
