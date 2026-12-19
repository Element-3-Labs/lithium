-- Grabs never taken again: a release replaced ("find another release") or a download that
-- finished. A download removed by hand before it finished may be grabbed again
-- (acquire/monitor.rs, grab_best); removing the title from Wanted stops every search for it.
ALTER TABLE grab_history ADD COLUMN rejected INTEGER NOT NULL DEFAULT 0;
