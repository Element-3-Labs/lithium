-- What new titles a person, a channel or a server channel is told about (see notify::Filters).
-- A person's libraries: a JSON array of library ids, NULL for every library. Kept apart from
-- `users.notifications`, which is synced to their other servers (library ids are this server's).
ALTER TABLE users ADD COLUMN notify_libraries TEXT;
-- A channel's own filters (JSON: libraries, skip_genres, announce; absent = as its person chose).
ALTER TABLE notification_channels ADD COLUMN filters TEXT NOT NULL DEFAULT '{}';
-- A server channel's genres to skip and what counts as new (its libraries keep their column).
ALTER TABLE server_channels ADD COLUMN filters TEXT NOT NULL DEFAULT '{}';

-- New titles waiting for their details before they're told: titles of the library above
-- `after_item`. `first`: its first scan (told in one line).
CREATE TABLE new_titles_pending (
    library_id INTEGER PRIMARY KEY REFERENCES libraries (id) ON DELETE CASCADE,
    after_item INTEGER NOT NULL,
    first      INTEGER NOT NULL DEFAULT 0,
    since      TEXT NOT NULL
);

-- Titles told lately, so a title found again (moved files) isn't told twice within 30 days.
CREATE TABLE announced_titles (
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    key        TEXT NOT NULL,
    at         TEXT NOT NULL,
    PRIMARY KEY (library_id, key)
);
