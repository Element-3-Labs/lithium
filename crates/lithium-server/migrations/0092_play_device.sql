-- Where each play happened, for each person's history: the device (its session's name, kept when
-- the session goes) and how it played: `direct`, `remux` or `transcode` (the most converted seen).
ALTER TABLE plays ADD COLUMN device TEXT;
ALTER TABLE plays ADD COLUMN method TEXT;
