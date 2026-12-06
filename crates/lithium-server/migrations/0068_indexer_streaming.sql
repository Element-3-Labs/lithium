-- Whether an indexer's torrents may be streamed (pieces fetched out of order). Private trackers
-- often forbid it and ban accounts that do, so private sites start without it.
ALTER TABLE indexers ADD COLUMN allow_streaming INTEGER NOT NULL DEFAULT 1;
UPDATE indexers SET allow_streaming = 0
WHERE kind = 'cardigann' AND definition LIKE '%' || char(10) || 'type: private%';
