-- Every link is copied again once: its posters are fetched ahead, and movies with a file here take
-- their info from it while no TMDB key is set (src/linked.rs).
UPDATE links SET stamp = NULL;
