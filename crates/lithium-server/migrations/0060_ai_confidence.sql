-- A match an AI model found: how sure it is (0–100); none for other matches.
ALTER TABLE items ADD COLUMN ai_confidence INTEGER;
