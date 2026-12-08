-- The server's own channels (a public Telegram channel, an admins' Discord…), next to each
-- person's: the same kinds but "this device", with the notifications and libraries they carry.
CREATE TABLE server_channels (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('telegram', 'discord', 'slack', 'email', 'ntfy', 'webhook')),
    name        TEXT NOT NULL,
    -- Nothing secret: a chat id, an address, an ntfy topic and server.
    config      TEXT NOT NULL DEFAULT '{}',
    -- Sealed (see share::secrets): a bot token, a webhook URL, an ntfy token.
    secret      TEXT,
    enabled     INTEGER NOT NULL DEFAULT 1,
    -- The notification keys it gets (JSON array).
    kinds       TEXT NOT NULL DEFAULT '[]',
    -- The library ids it is told about (JSON array); NULL = every library.
    libraries   TEXT,
    last_error  TEXT,
    last_ok_at  TEXT,
    created_at  TEXT NOT NULL
);
