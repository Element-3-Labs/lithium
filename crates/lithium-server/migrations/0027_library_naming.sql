-- A library's own naming templates; NULL uses the server's (Settings → Downloads).
ALTER TABLE libraries ADD COLUMN movie_template TEXT;
ALTER TABLE libraries ADD COLUMN episode_template TEXT;
