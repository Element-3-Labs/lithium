-- Warnings on Home a person has acknowledged ("Got it"): hidden for them while the warning
-- reads the same. Cleared once the warning is gone, so it shows again if it comes back.
CREATE TABLE warning_acks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (user_id, kind, text)
);
