-- Single-use invite links that create an account with library grants.
CREATE TABLE invites (
    id         INTEGER PRIMARY KEY,
    -- SHA-256 of the code; the code itself is only shown once, at creation.
    code_hash  TEXT NOT NULL UNIQUE,
    -- Deleting the inviter revokes their pending invites.
    created_by INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('admin', 'user')),
    note       TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at    TEXT,
    used_by    INTEGER REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE invite_libraries (
    invite_id  INTEGER NOT NULL REFERENCES invites (id) ON DELETE CASCADE,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    PRIMARY KEY (invite_id, library_id)
);
