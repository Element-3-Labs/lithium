-- A link goes both ways: whether that server holds its token for this one (src/linked.rs, `offer`).
ALTER TABLE links ADD COLUMN returned INTEGER NOT NULL DEFAULT 0;
-- Servers already linked each way by two codes hold it.
UPDATE links SET returned = 1 WHERE server_key IN
    (SELECT u.home_key FROM users u JOIN server_links s ON s.user_id = u.id);
-- Every link is copied again once: what each takes from the other follows new rules.
UPDATE links SET stamp = NULL;
