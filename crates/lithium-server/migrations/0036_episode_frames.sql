-- Episodes no longer take provider images: their picture is a frame of their video, their
-- colours their season's. Stills Lithium stored are removed by the artwork pass; the owner's
-- own pictures next to the media are kept and not touched.
UPDATE items SET poster_remote = NULL, backdrop_remote = NULL, colors = NULL,
    artwork_pending = CASE
        WHEN poster IS NOT NULL OR backdrop IS NOT NULL
          OR local_poster IN (SELECT path FROM written_files)
          OR local_backdrop IN (SELECT path FROM written_files) THEN 1
        ELSE artwork_pending END
WHERE kind = 'episode';
