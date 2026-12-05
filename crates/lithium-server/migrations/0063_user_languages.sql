-- The language each person speaks (speech recognition, spoken replies) and reads descriptions in.
-- Null: the device's language.
ALTER TABLE users ADD COLUMN spoken_language TEXT;
ALTER TABLE users ADD COLUMN content_language TEXT;
