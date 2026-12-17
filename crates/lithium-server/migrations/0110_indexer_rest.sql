-- When an indexer that limited requests (429) or stopped Lithium at a browser check may be
-- searched by the server again: kept so a restart doesn't end the rest.
ALTER TABLE indexers ADD COLUMN rests_until TEXT;
