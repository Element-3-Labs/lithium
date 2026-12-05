-- API tokens for agents and scripts: sessions of kind 'api', with a scope and their own expiry
-- (device sessions keep expiring after 90 idle days; API tokens only at expires_at, if set).
ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'device' CHECK (kind IN ('device', 'api'));
ALTER TABLE sessions ADD COLUMN scope TEXT CHECK (scope IN ('read', 'control', 'full'));
ALTER TABLE sessions ADD COLUMN expires_at TEXT;
