-- Profile details: contact email, language preferences, PIN for switching on shared devices.
ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN audio_language TEXT;
ALTER TABLE users ADD COLUMN subtitle_mode TEXT NOT NULL DEFAULT 'forced'
    CHECK (subtitle_mode IN ('off', 'forced', 'always'));
ALTER TABLE users ADD COLUMN subtitle_language TEXT;
ALTER TABLE users ADD COLUMN pin_hash TEXT;

CREATE UNIQUE INDEX users_email ON users (lower(email)) WHERE email IS NOT NULL;

-- Profile photos (512 px JPEG). `version` changes with the image and busts caches.
CREATE TABLE user_avatars (
    user_id    INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    image      BLOB NOT NULL,
    version    TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
