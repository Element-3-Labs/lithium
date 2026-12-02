-- Later: what someone finished (watched, or played to the end) leaves their Later, unless they keep it.
ALTER TABLE users ADD COLUMN keep_finished_in_later INTEGER NOT NULL DEFAULT 0;
