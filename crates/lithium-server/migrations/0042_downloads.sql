-- Whether a person may download media: NULL is the default for the account kind (local yes,
-- remote no). The server-wide switch is the `media_downloads` setting (absent: off).
ALTER TABLE users ADD COLUMN downloads INTEGER;
