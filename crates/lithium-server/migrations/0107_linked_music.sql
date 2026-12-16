-- Linked servers' music: what a song's row shows of its file, which stays on its server.
-- Its file name there has no folder: a name to show, never a path to open.
ALTER TABLE linked_sources ADD COLUMN file_name TEXT;
-- As media_files.probe, only what is shown: container, duration, bitrate and the audio stream.
ALTER TABLE linked_sources ADD COLUMN probe TEXT;
ALTER TABLE linked_sources ADD COLUMN loudness REAL;
ALTER TABLE linked_sources ADD COLUMN loudness_peak REAL;
CREATE INDEX linked_sources_library ON linked_sources (link_library_id);

-- The file each item plays: its newest one here, else a linked server's (a negative id, as the API
-- gives them). One row per item, found by index: join it or read it by item_id.
CREATE VIEW played_files AS
SELECT i.id AS item_id, coalesce(m.id, -l.id) AS id,
    iif(m.id IS NULL, coalesce(l.file_name, iif(l.id IS NULL, NULL, 'linked')), m.path) AS path,
    iif(m.id IS NULL, coalesce(l.probe, json_object('duration', l.length)), m.probe) AS probe,
    iif(m.id IS NULL, l.size, m.size) AS size,
    iif(m.id IS NULL, l.loudness, m.loudness) AS loudness,
    iif(m.id IS NULL, l.loudness_peak, m.loudness_peak) AS loudness_peak
FROM items i
LEFT JOIN media_files m ON m.id = (SELECT max(id) FROM media_files WHERE item_id = i.id)
LEFT JOIN linked_sources l ON m.id IS NULL AND l.id = (SELECT min(id) FROM linked_sources WHERE item_id = i.id);
