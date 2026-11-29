-- Per-user UI preferences (follow the user across devices).
ALTER TABLE users ADD COLUMN advanced INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN setup_dismissed INTEGER NOT NULL DEFAULT 0;
