-- Network shares the server connects to itself (SMB 2/3). Library folders on a share are stored as
-- `smb://host[:port]/share/path` and find their share here by host, port and share name.
CREATE TABLE network_shares (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    host       TEXT NOT NULL,
    port       INTEGER NOT NULL DEFAULT 445,
    share      TEXT NOT NULL,
    username   TEXT NOT NULL DEFAULT '',
    domain     TEXT NOT NULL DEFAULT '',
    -- The password, encrypted with <data dir>/secrets.key (see share/secrets.rs); never returned.
    secret     TEXT,
    created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX network_shares_address ON network_shares (lower(host), port, lower(share));
