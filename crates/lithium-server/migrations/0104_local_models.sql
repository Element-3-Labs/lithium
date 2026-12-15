-- AI models this server downloaded and runs itself (kind 'local'): their file in data/models, and
-- its SHA-256 as downloaded.
ALTER TABLE ai_models ADD COLUMN local_file TEXT;
ALTER TABLE ai_models ADD COLUMN local_sha256 TEXT;
