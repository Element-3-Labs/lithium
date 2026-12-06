-- Languages of torrent releases (ISO 639-2 codes).

-- An indexer's language for releases whose name gives none (a French tracker: French), and the
-- only languages kept from it (empty: any).
ALTER TABLE indexers ADD COLUMN default_language TEXT;
ALTER TABLE indexers ADD COLUMN languages TEXT NOT NULL DEFAULT '[]';

-- A streaming library's languages (empty: any); each person picks among them.
ALTER TABLE libraries ADD COLUMN languages TEXT NOT NULL DEFAULT '[]';

-- The library languages a title has an accepted release in (empty: not known yet).
ALTER TABLE availability ADD COLUMN languages TEXT NOT NULL DEFAULT '[]';

-- A person's choice among a streaming library's languages; none: their own languages.
CREATE TABLE library_languages (
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    languages  TEXT NOT NULL,
    PRIMARY KEY (user_id, library_id)
);
