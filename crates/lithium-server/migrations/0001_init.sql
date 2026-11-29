-- Server identity: exactly one row, created on first start.
CREATE TABLE server_identity (
    id         TEXT PRIMARY KEY NOT NULL CHECK (id = 'self'),
    server_id  TEXT NOT NULL,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL
);
