-- A person's own data as stamped entries, so every server they use keeps a copy (see src/sync.rs):
-- `setting:<name>`, `state:<ref>`, `favorite:<ref>`, `later:<ref>`, `playlist:<sync_id>`.
CREATE TABLE user_sync (
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    key        TEXT NOT NULL,
    -- JSON; `null` for a removed entry.
    value      TEXT NOT NULL,
    -- When it changed, in milliseconds since 1970; 0: before entries existed (oldest of all).
    changed_at INTEGER NOT NULL,
    deleted    INTEGER NOT NULL DEFAULT 0,
    -- Names a title this server doesn't have (yet): applied after a scan or a match.
    pending    INTEGER NOT NULL DEFAULT 0,
    -- Grows with each stored change of the account: readers ask for what changed after theirs.
    seq        INTEGER NOT NULL,
    PRIMARY KEY (user_id, key)
);
CREATE INDEX user_sync_seq ON user_sync (user_id, seq);
CREATE INDEX user_sync_pending ON user_sync (user_id) WHERE pending = 1;

-- A playlist's id on every server of its owner.
ALTER TABLE playlists ADD COLUMN sync_id TEXT;
UPDATE playlists SET sync_id = lower(hex(randomblob(16)));
CREATE UNIQUE INDEX playlists_sync ON playlists (owner_id, sync_id);

-- Albums and artists are found by MusicBrainz id when an entry names one of their tracks.
CREATE INDEX items_musicbrainz ON items (json_extract(external_ids, '$.musicbrainz'));

-- What existed before: settings that differ from their defaults (stamped 0: any real change
-- elsewhere wins), history at its last play, Favorites and Later when added, manual playlists at
-- their last change. Refs as `sync::REF` (checked by the db.rs upgrade test).
INSERT OR IGNORE INTO user_sync (user_id, key, value, changed_at, deleted, pending, seq)
SELECT user_id, key, value, changed_at, 0, 0,
       row_number() OVER (PARTITION BY user_id ORDER BY changed_at, key)
FROM (
    SELECT id AS user_id, 'setting:audio_language' AS key, json_quote(audio_language) AS value, 0 AS changed_at FROM users WHERE audio_language IS NOT NULL
    UNION ALL SELECT id, 'setting:subtitle_mode', json_quote(subtitle_mode), 0 FROM users WHERE subtitle_mode != 'forced'
    UNION ALL SELECT id, 'setting:subtitle_language', json_quote(subtitle_language), 0 FROM users WHERE subtitle_language IS NOT NULL
    UNION ALL SELECT id, 'setting:spoken_language', json_quote(spoken_language), 0 FROM users WHERE spoken_language IS NOT NULL
    UNION ALL SELECT id, 'setting:content_language', json_quote(content_language), 0 FROM users WHERE content_language IS NOT NULL
    UNION ALL SELECT id, 'setting:email', json_quote(email), 0 FROM users WHERE email IS NOT NULL
    UNION ALL SELECT id, 'setting:advanced', 'true', 0 FROM users WHERE advanced
    UNION ALL SELECT id, 'setting:share_activity', 'false', 0 FROM users WHERE NOT share_activity
    UNION ALL SELECT id, 'setting:keep_finished_in_later', 'true', 0 FROM users WHERE keep_finished_in_later
    UNION ALL SELECT id, 'setting:equalizer', equalizer, 0 FROM users WHERE json_valid(equalizer)
    UNION ALL SELECT id, 'setting:sidebar', sidebar, 0 FROM users WHERE json_valid(sidebar)
    UNION ALL SELECT id, 'setting:notifications', notifications, 0 FROM users WHERE json_valid(notifications)
    UNION ALL
    -- One entry per title: of several copies, the one played last (SQLite's bare columns with max()).
    SELECT user_id, 'state:' || ref, value, max(changed_at) FROM (
        SELECT s.user_id,
            CASE i.kind
                WHEN 'episode' THEN (CASE WHEN g.kind = 'show' THEN coalesce('thetvdb-' || json_extract(g.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(g.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(g.external_ids, '$.tmdb'), 'imdb-' || json_extract(g.external_ids, '$.imdb')) END) || '~' || p.index_number || 'e' || i.index_number
                WHEN 'season' THEN (CASE WHEN p.kind = 'show' THEN coalesce('thetvdb-' || json_extract(p.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(p.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(p.external_ids, '$.tmdb'), 'imdb-' || json_extract(p.external_ids, '$.imdb')) END) || '~' || i.index_number
                WHEN 'track' THEN (CASE WHEN p.kind = 'album' THEN 'mb-' || json_extract(p.external_ids, '$.musicbrainz') END) || '~t' || i.index_number
                WHEN 'show' THEN coalesce('thetvdb-' || json_extract(i.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(i.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                WHEN 'artist' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
                WHEN 'album' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
                WHEN 'movie' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                WHEN 'video' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
            END AS ref,
            json_object('position', s.position, 'watched', json(CASE WHEN s.watched THEN 'true' ELSE 'false' END),
                        'play_count', s.play_count, 'last_played_at', s.last_played_at) AS value,
            coalesce(CAST(round((julianday(s.last_played_at) - 2440587.5) * 86400000) AS INTEGER), 0) AS changed_at
        FROM user_item_state s JOIN items i ON i.id = s.item_id
            LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id
    ) WHERE ref IS NOT NULL GROUP BY user_id, ref
    UNION ALL
    SELECT owner_id, (CASE kind WHEN 'favorites' THEN 'favorite:' ELSE 'later:' END) || ref,
           json_object('added_at', added_at), max(changed_at) FROM (
        SELECT pl.owner_id, pl.kind, e.added_at,
            CASE i.kind
                WHEN 'episode' THEN (CASE WHEN g.kind = 'show' THEN coalesce('thetvdb-' || json_extract(g.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(g.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(g.external_ids, '$.tmdb'), 'imdb-' || json_extract(g.external_ids, '$.imdb')) END) || '~' || p.index_number || 'e' || i.index_number
                WHEN 'season' THEN (CASE WHEN p.kind = 'show' THEN coalesce('thetvdb-' || json_extract(p.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(p.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(p.external_ids, '$.tmdb'), 'imdb-' || json_extract(p.external_ids, '$.imdb')) END) || '~' || i.index_number
                WHEN 'track' THEN (CASE WHEN p.kind = 'album' THEN 'mb-' || json_extract(p.external_ids, '$.musicbrainz') END) || '~t' || i.index_number
                WHEN 'show' THEN coalesce('thetvdb-' || json_extract(i.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(i.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                WHEN 'artist' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
                WHEN 'album' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
                WHEN 'movie' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                WHEN 'video' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
            END AS ref,
            coalesce(CAST(round((julianday(e.added_at) - 2440587.5) * 86400000) AS INTEGER), 0) AS changed_at
        FROM playlists pl JOIN playlist_items e ON e.playlist_id = pl.id JOIN items i ON i.id = e.item_id
            LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id
        WHERE pl.kind IN ('favorites', 'later')
    ) WHERE ref IS NOT NULL GROUP BY owner_id, kind, ref
    UNION ALL
    SELECT pl.owner_id, 'playlist:' || pl.sync_id,
        json_object('name', pl.name, 'description', pl.description, 'items', json((
            SELECT json_group_array(ref) FROM (
                SELECT CASE i.kind
                    WHEN 'episode' THEN (CASE WHEN g.kind = 'show' THEN coalesce('thetvdb-' || json_extract(g.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(g.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(g.external_ids, '$.tmdb'), 'imdb-' || json_extract(g.external_ids, '$.imdb')) END) || '~' || p.index_number || 'e' || i.index_number
                    WHEN 'season' THEN (CASE WHEN p.kind = 'show' THEN coalesce('thetvdb-' || json_extract(p.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(p.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(p.external_ids, '$.tmdb'), 'imdb-' || json_extract(p.external_ids, '$.imdb')) END) || '~' || i.index_number
                    WHEN 'track' THEN (CASE WHEN p.kind = 'album' THEN 'mb-' || json_extract(p.external_ids, '$.musicbrainz') END) || '~t' || i.index_number
                    WHEN 'show' THEN coalesce('thetvdb-' || json_extract(i.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(i.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                    WHEN 'artist' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
                    WHEN 'album' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
                    WHEN 'movie' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                    WHEN 'video' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
                END AS ref
                FROM playlist_items e JOIN items i ON i.id = e.item_id
                    LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id
                WHERE e.playlist_id = pl.id AND ref IS NOT NULL ORDER BY e.position, e.id
            )))),
        coalesce(CAST(round((julianday(pl.updated_at) - 2440587.5) * 86400000) AS INTEGER), 0)
    FROM playlists pl WHERE pl.kind = 'manual'
);
