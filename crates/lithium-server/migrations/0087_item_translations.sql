-- Titles, summaries and taglines in the languages people chose ("Language of descriptions"),
-- from the metadata provider. A fetch that found nothing keeps a row with empty fields (not asked again
-- until the item's metadata is refreshed after `fetched_at`).
CREATE TABLE item_translations (
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    language TEXT NOT NULL,
    title TEXT,
    overview TEXT,
    tagline TEXT,
    fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (item_id, language)
);
