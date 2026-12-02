-- Titles are matched across libraries by provider id (a stream and the person's own copy of the
-- same movie or show, see api/items.rs `stream_state`): indexes keep that a lookup per title.
CREATE INDEX items_tmdb ON items (json_extract(external_ids, '$.tmdb')) WHERE parent_id IS NULL;
CREATE INDEX items_imdb ON items (json_extract(external_ids, '$.imdb')) WHERE parent_id IS NULL;
CREATE INDEX items_thetvdb ON items (json_extract(external_ids, '$.thetvdb')) WHERE parent_id IS NULL;
CREATE INDEX items_tvmaze ON items (json_extract(external_ids, '$.tvmaze')) WHERE parent_id IS NULL;
