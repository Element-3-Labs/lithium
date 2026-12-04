-- Feature requests and issue reports from the site. Kept even when email isn't set up yet.
CREATE TABLE feedback (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,            -- 'feature' or 'issue'
  fields TEXT NOT NULL,          -- the checked form, as JSON
  email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  mailed INTEGER NOT NULL DEFAULT 0
);
