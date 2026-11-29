-- Release dates of wanted movies (TMDB), as YYYY-MM-DD, for the calendar.
ALTER TABLE wanted ADD COLUMN cinema_date TEXT;
ALTER TABLE wanted ADD COLUMN digital_date TEXT;
ALTER TABLE wanted ADD COLUMN physical_date TEXT;
