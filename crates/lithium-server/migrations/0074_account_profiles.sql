-- Profiles of an account: a family member is a profile of the account holder, who alone signs in.
-- Households (0055) become profiles: the holder is the household's owner or admin who linked it
-- first; its people who watch become the holder's profiles, keeping their history.
ALTER TABLE users ADD COLUMN profile_of INTEGER REFERENCES users (id) ON DELETE CASCADE;

UPDATE users SET profile_of = (
    SELECT h.id FROM users h
    WHERE h.household_id = users.household_id AND h.role IN ('owner', 'admin')
    ORDER BY (SELECT min(t.id) FROM household_tokens t WHERE t.user_id = h.id) IS NULL,
             (SELECT min(t.id) FROM household_tokens t WHERE t.user_id = h.id), h.id
    LIMIT 1)
WHERE household_id IS NOT NULL AND role = 'user' AND kind = 'local';

CREATE INDEX users_profile_of ON users (profile_of) WHERE profile_of IS NOT NULL;

-- A profile has the same uid on every server: the household's uid for the person.
UPDATE users SET uid = person_uid
WHERE profile_of IS NOT NULL AND person_uid IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM users o WHERE o.uid = users.person_uid);

-- The holder's profiles travel to their other servers (stamped 0: any real change elsewhere wins).
INSERT OR IGNORE INTO user_sync (user_id, key, value, changed_at, deleted, pending, seq)
SELECT p.profile_of, 'profile:' || p.uid,
       json_object('name', p.display_name, 'max_age', p.max_age,
                   'requests', json(CASE WHEN p.requests = 'none' THEN 'false' ELSE 'true' END),
                   'pin_hash', p.pin_hash),
       0, 0, 0,
       coalesce((SELECT max(seq) FROM user_sync s WHERE s.user_id = p.profile_of), 0)
         + row_number() OVER (PARTITION BY p.profile_of ORDER BY p.id)
FROM users p WHERE p.profile_of IS NOT NULL;

DROP INDEX users_household_person;
ALTER TABLE users DROP COLUMN household_id;
ALTER TABLE users DROP COLUMN person_uid;
DROP TABLE household_tokens;
DROP TABLE households;
