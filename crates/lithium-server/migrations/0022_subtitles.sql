-- Subtitles Lithium downloaded (OpenSubtitles). They live in <data>/subtitles/, never next to the media.
-- shortcut: when the scanner drops a media file, its rows go (cascade) but the .srt files stay until the
-- data folder is cleaned; a full solution would remove them with the row.
CREATE TABLE subtitles (
    id               INTEGER PRIMARY KEY,
    file_id          INTEGER NOT NULL REFERENCES media_files (id) ON DELETE CASCADE,
    -- ISO 639-2 (bibliographic) code.
    language         TEXT NOT NULL,
    forced           INTEGER NOT NULL DEFAULT 0,
    hearing_impaired INTEGER NOT NULL DEFAULT 0,
    provider         TEXT NOT NULL,
    provider_file_id TEXT,
    release          TEXT,
    path             TEXT NOT NULL,
    added_at         TEXT NOT NULL
);
CREATE INDEX subtitles_file ON subtitles (file_id);
