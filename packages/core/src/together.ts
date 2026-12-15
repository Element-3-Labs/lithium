/** Watch together: what a player does to follow its group. */

/** A group as the server describes it (`GroupView`). */
export interface TogetherGroup {
  code: string
  item_id: number
  title: string
  host: string
  members: { key: string; name: string; buffering: boolean }[]
  playing: boolean
  waiting: boolean
  /** Seconds into the title, when the server sent it. */
  position: number
  by?: string | null
  version: number
}

/** Further apart than this, a player jumps to the group's position. */
export const TOGETHER_DRIFT = 2

/**
 * What member `me`'s player does to match `group`: play or pause, and where to jump (if it's too
 * far off). It waits for the others buffering, not for itself (its own loading goes on).
 */
export function followGroup(group: TogetherGroup, me: string, local: { position: number }): { play: boolean; seek: number | null } {
  const play = group.playing && !group.members.some((m) => m.buffering && m.key !== me)
  const seek = Math.abs(local.position - group.position) > TOGETHER_DRIFT ? group.position : null
  return { play, seek }
}

/** Who is in the group, as a line ("Sam, Kim and you"). */
export function togetherMembers(group: TogetherGroup, me: string): string {
  const names = group.members.map((m) => (m.key === me ? 'you' : m.name))
  const others = names.filter((n) => n !== 'you')
  const all = names.includes('you') ? [...others, 'you'] : others
  return all.length <= 1 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}

/** A code as typed: its letters and digits, upper case. */
export const togetherCode = (typed: string) => typed.replace(/[^a-z0-9]/gi, '').toUpperCase()
