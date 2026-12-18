-- The media types an indexer is used for: a JSON list of `movie`, `show`, `album`; empty: all.
ALTER TABLE indexers ADD COLUMN media TEXT NOT NULL DEFAULT '[]';
