-- A wanted show TVmaze reports ended: once its monitored episodes are all in, it leaves the list.
-- Known shows learn it at their next daily refresh.
ALTER TABLE wanted ADD COLUMN ended INTEGER NOT NULL DEFAULT 0;

-- The title a file was imported for (kind:provider:provider_id), kept when its wanted entry leaves:
-- wanted again for an upgrade, the older copy Lithium imported is still found and replaced.
ALTER TABLE imported_files ADD COLUMN title_key TEXT;
UPDATE imported_files SET title_key = (SELECT w.kind || ':' || w.provider || ':' || w.provider_id
                                       FROM wanted w WHERE w.id = imported_files.wanted_id);
