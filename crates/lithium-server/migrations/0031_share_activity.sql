-- Whether others see this person's avatar on what they watched (Home → Top watched).
-- Their plays count in the ranking either way.
ALTER TABLE users ADD COLUMN share_activity INTEGER NOT NULL DEFAULT 1;
