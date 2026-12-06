-- Notifications: each person's switches (JSON `{on, kinds: {key: bool}}`, null = the defaults)
-- and their channels (Telegram, Discord, Slack, email, ntfy, a webhook, or one of their devices).
ALTER TABLE users ADD COLUMN notifications TEXT;

CREATE TABLE notification_channels (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('telegram', 'discord', 'slack', 'email', 'ntfy', 'webhook', 'device')),
    name        TEXT NOT NULL,
    -- Nothing secret: a chat id, an address, an ntfy topic and server.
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
CREATE INDEX notification_channels_user ON notification_channels (user_id);

-- When the requester was told their request arrived; set for those already here, so an upgrade
-- tells nobody about old ones.
ALTER TABLE requests ADD COLUMN available_told_at TEXT;
UPDATE requests SET available_told_at = coalesce(decided_at, created_at)
 WHERE status = 'accepted' AND EXISTS (
     SELECT 1 FROM items i WHERE i.kind = requests.kind
        AND json_extract(i.external_ids, '$.' || requests.provider) = requests.provider_id);

