-- Libraries are scanned when something changes (watchers, share notifications, downloads, Scan
-- now, the webhook). This optional interval (minutes) adds a quick check for shares whose NAS
-- doesn't report changes made on the NAS itself. NULL: no periodic check (the default).
ALTER TABLE libraries ADD COLUMN check_every_minutes INTEGER;
