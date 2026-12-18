import { execFileSync } from 'node:child_process'

/**
 * Leaves `username` at `position` of `duration` seconds in item `id`, as after a long enough play. The
 * fixture's clips are seconds long, under the 2 minutes a title needs to resume: the state is written
 * directly (in the server's database, `DB`).
 */
export function resumeAt(id, position, duration, username = 'alex') {
  const at = "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')"
  execFileSync('sqlite3', [
    '-cmd',
    '.timeout 5000',
    process.env.DB,
    `INSERT INTO user_item_state (user_id, item_id, position, duration, last_played_at)
     VALUES ((SELECT id FROM users WHERE username = '${username}'), ${Number(id)}, ${Number(position)}, ${Number(duration)}, ${at})
     ON CONFLICT (user_id, item_id) DO UPDATE SET position = excluded.position, duration = excluded.duration, watched = 0, last_played_at = ${at}`,
  ])
}
