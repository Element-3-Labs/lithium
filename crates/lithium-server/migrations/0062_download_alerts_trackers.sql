-- When an unfinished download last had no peer (cleared when it finds one), and tracker URLs
-- the admin added (a JSON list).
ALTER TABLE downloads ADD COLUMN stalled_since TEXT;
ALTER TABLE downloads ADD COLUMN extra_trackers TEXT;
