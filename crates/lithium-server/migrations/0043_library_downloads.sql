-- Whether people may download this library's media (on top of the server switch and their own
-- permission). On by default, so the server switch keeps working as before; a library can opt out.
ALTER TABLE libraries ADD COLUMN allow_downloads INTEGER NOT NULL DEFAULT 1;
