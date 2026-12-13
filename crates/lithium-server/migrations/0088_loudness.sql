-- Volume leveling (ReplayGain): each song file's loudness as measured by ffmpeg's EBU R128 meter
-- (integrated loudness in LUFS, true peak in dBTP; a silent file's peak stays null), or why it
-- couldn't be; and each album's, over all its songs. A changed file is a new row: measured again.
ALTER TABLE media_files ADD COLUMN loudness REAL;
ALTER TABLE media_files ADD COLUMN loudness_peak REAL;
ALTER TABLE media_files ADD COLUMN loudness_error TEXT;
ALTER TABLE items ADD COLUMN album_loudness REAL;
ALTER TABLE items ADD COLUMN album_peak REAL;
