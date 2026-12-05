-- Downloads are always named with the library's naming: the per-library choice is gone.
ALTER TABLE libraries DROP COLUMN rename_imports;
