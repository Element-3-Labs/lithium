-- Intro and credits, found by the markers job (seconds in the file); markers_checked once looked at.
ALTER TABLE media_files ADD COLUMN intro_start REAL;
ALTER TABLE media_files ADD COLUMN intro_end REAL;
ALTER TABLE media_files ADD COLUMN credits_start REAL;
ALTER TABLE media_files ADD COLUMN markers_checked INTEGER NOT NULL DEFAULT 0;
