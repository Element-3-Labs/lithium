-- WhatsApp channels, sent from the number the server links: the kind's CHECK changes, so SQLite
-- rebuilds both tables (foreign keys are off during migrations).
CREATE TABLE notification_channels_new (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('telegram', 'discord', 'slack', 'email', 'ntfy', 'webhook', 'device', 'whatsapp')),
    name        TEXT NOT NULL,
    -- Nothing secret: a chat id, an address, an ntfy topic and server, a phone number.
    config      TEXT NOT NULL DEFAULT '{}',
    -- Sealed (see share::secrets): a bot token, a webhook URL, an ntfy token.
    secret      TEXT,
    -- "This device": the device session it shows on (gone with the session).
    session_id  INTEGER REFERENCES sessions (id) ON DELETE CASCADE,
    enabled     INTEGER NOT NULL DEFAULT 1,
    -- Per notification: true or false over the person's switch (absent = the same).
    overrides   TEXT NOT NULL DEFAULT '{}',
    last_error  TEXT,
    last_ok_at  TEXT,
    created_at  TEXT NOT NULL
);
INSERT INTO notification_channels_new
    SELECT id, user_id, kind, name, config, secret, session_id, enabled, overrides, last_error,
           last_ok_at, created_at
      FROM notification_channels;
DROP TABLE notification_channels;
ALTER TABLE notification_channels_new RENAME TO notification_channels;
CREATE INDEX notification_channels_user ON notification_channels (user_id);

CREATE TABLE server_channels_new (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL CHECK (kind IN ('telegram', 'discord', 'slack', 'email', 'ntfy', 'webhook', 'whatsapp')),
    name        TEXT NOT NULL,
    -- Nothing secret: a chat id, an address, an ntfy topic and server, a WhatsApp group.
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
INSERT INTO server_channels_new
    SELECT id, kind, name, config, secret, enabled, kinds, libraries, last_error, last_ok_at,
           created_at
      FROM server_channels;
DROP TABLE server_channels;
ALTER TABLE server_channels_new RENAME TO server_channels;
