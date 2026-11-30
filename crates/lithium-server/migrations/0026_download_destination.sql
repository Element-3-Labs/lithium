-- The library a download is imported into; NULL uses its wanted entry's library.
ALTER TABLE downloads ADD COLUMN library_id INTEGER REFERENCES libraries (id) ON DELETE SET NULL;
