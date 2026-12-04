-- A person's sidebar (JSON: the order of its entries, the hidden ones, Playlists folded); null: the default.
ALTER TABLE users ADD COLUMN sidebar TEXT;
