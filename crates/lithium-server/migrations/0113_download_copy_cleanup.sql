-- When its files were deleted from the downloads folder, once done sharing and in a library.
ALTER TABLE downloads ADD COLUMN files_removed_at TEXT;
