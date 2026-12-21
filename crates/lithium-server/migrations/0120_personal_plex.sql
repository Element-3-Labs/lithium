-- A person's own Plex, connected from their Watch history: its state comes to their account only.
-- Without an owner, a connection is the server's (admins).
ALTER TABLE app_connections ADD COLUMN owner_user_id INTEGER REFERENCES users (id) ON DELETE CASCADE;
CREATE UNIQUE INDEX app_connections_owner ON app_connections (owner_user_id) WHERE owner_user_id IS NOT NULL;
