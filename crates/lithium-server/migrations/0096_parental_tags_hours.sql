-- Finer parental controls: titles hidden by tag, an optional list of the only tags shown (NULL:
-- everything), and viewing hours (JSON periods; NULL: any time).
ALTER TABLE users ADD COLUMN blocked_tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE users ADD COLUMN allowed_tags TEXT;
ALTER TABLE users ADD COLUMN schedule TEXT;
