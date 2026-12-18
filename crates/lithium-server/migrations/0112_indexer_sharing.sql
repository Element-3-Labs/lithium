-- Per-indexer sharing. seed_both: its ratio and time are both needed (1, private trackers'
-- minimums; existing rules keep that) or either is enough (0).
ALTER TABLE indexers ADD COLUMN seed_both INTEGER NOT NULL DEFAULT 1;
-- Its finished downloads leave the list; null follows the Downloads settings.
ALTER TABLE indexers ADD COLUMN remove_when_done INTEGER;
-- Upload cap for its downloads in KB/s; null or 0 is none.
ALTER TABLE indexers ADD COLUMN upload_limit INTEGER;
