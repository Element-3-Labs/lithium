import { type ControlResult, type Entry, type PlayerControl, type PlayingSource, type Queue, type QueueEdit, refOf, type Repeat, sameServerSongs } from '@lithium/core'
import { parseRef } from '@lithium/core/src/commands/playback'

/**
 * The commands another app or an agent sends this TV (web lib/agentControl.ts), kept free of React
 * Native so they can be checked: the player and queue they act on are passed in.
 */

/** What plays on this TV now, video or music, with its controls. */
export type Now = PlayingSource & {
  toggle: () => void
  seek?: (seconds: number) => void
  stop?: () => void
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** A player control on what plays here; `jump` plays the queue's song at a report's index. */
export function playerControl(command: PlayerControl, now: Now | null, music: Queue | null, jump: (index: number) => void): ControlResult {
  const { command: name } = command
  // tvOS sets the volume on the TV or the receiver, never in an app.
  if (name === 'louder' || name === 'softer' || name === 'mute' || name === 'volume') return { ok: false, message: 'No volume control here' }
  if (!now) return { ok: false, message: 'Nothing is playing' }
  switch (name) {
    case 'toggle':
      now.toggle()
      return { ok: true, message: now.paused ? 'Playing' : 'Paused' }
    case 'play':
      if (now.paused) now.toggle()
      return { ok: true, message: 'Playing' }
    case 'pause':
      if (!now.paused) now.toggle()
      return { ok: true, message: 'Paused' }
    case 'seek': {
      if (!now.seek) return { ok: false, message: "Can't seek a live stream" }
      if (!(now.duration > 0)) return { ok: false, message: "Can't seek this yet" }
      const to = Math.max(0, Math.min(command.position ?? 0, now.duration))
      now.seek(to)
      return { ok: true, message: `Moved to ${clock(to)}` }
    }
    case 'next':
      if (!now.next) return { ok: false, message: 'Nothing after this' }
      now.next()
      return { ok: true, message: 'Next' }
    case 'previous':
      // Past the first seconds, or with nothing before, it starts this one again (web `previous`).
      if (now.previous && (now.position <= 3 || !now.seek)) now.previous()
      else now.seek?.(0)
      return { ok: true, message: 'Previous' }
    case 'stop':
      now.stop?.()
      return { ok: true, message: 'Stopped' }
    case 'jump': {
      // The index counts in the report's queue.
      const song = now.kind === 'music' ? sameServerSongs(music)[command.index ?? -1] : undefined
      if (!song) return { ok: false, message: 'No such song in the queue' }
      jump(song.i)
      return { ok: true, message: `Playing ${song.entry.item.title}` }
    }
    default:
      return { ok: false, message: `Unknown control ${name}` }
  }
}

/** The ids of `refs` by server, for the servers this TV uses (`keys`), in their order; others left out. */
export function idsOn(refs: string[], keys: string[]): Map<string, number[]> {
  const by = new Map<string, number[]>()
  for (const r of refs.map(parseRef)) if (r && keys.includes(r.server)) by.set(r.server, [...(by.get(r.server) ?? []), r.id])
  return by
}

/** `entries` found on several servers, back in the order of `refs`. */
export function sortByRefs(entries: Entry[], refs: string[]): Entry[] {
  const at = (e: Entry) => refs.indexOf(`s-${e.server}-${e.item.id}`)
  return [...entries].sort((a, b) => at(a) - at(b))
}

/** "3 of 4" when some were left out. */
export const outOf = (found: number, asked: number) => (found < asked ? ` (${found} of ${asked})` : '')

/** What edits the queue (lib/queue.ts), passed in. */
export type QueueOps = {
  find: (refs: string[]) => Promise<Entry[]>
  playNext: (entries: Entry[]) => void
  addToQueue: (entries: Entry[]) => void
  move: (key: string, to: number) => void
  remove: (keys: string[]) => void
  clearUpcoming: () => void
  shuffle: () => void
  unshuffle: () => void
  setRepeat: (repeat: Repeat) => void
}

/** Another app's edit of this queue, counted in what the report showed (`sameServerSongs`). */
export async function editQueue(command: QueueEdit, music: Queue | null, ops: QueueOps): Promise<ControlResult> {
  const refs = command.refs ?? []
  if (command.action === 'next' || command.action === 'append') {
    const entries = await ops.find(refs)
    if (!entries.length) return { ok: false, message: 'None of these can play here' }
    ;(command.action === 'next' ? ops.playNext : ops.addToQueue)(entries)
    const what = entries.length === 1 ? entries[0]!.item.title : `${entries.length} songs`
    return { ok: true, message: `${command.action === 'next' ? 'Playing next' : 'Added to the queue'}: ${what}${outOf(entries.length, refs.length)}` }
  }
  const songs = sameServerSongs(music)
  if (!songs.length) return { ok: false, message: 'Nothing is queued' }
  const changed = { ok: false, message: 'The queue changed; try again' }
  switch (command.action) {
    case 'move': {
      const song = songs[command.index ?? -1]
      const target = songs[command.to ?? -1]
      if (!song || !target || refOf(song.entry) !== refs[0]) return changed
      ops.move(song.entry.key, target.i)
      return { ok: true, message: `Moved ${song.entry.item.title}` }
    }
    case 'remove': {
      const keys = songs.filter(({ entry }) => refs.includes(refOf(entry))).map(({ entry }) => entry.key)
      if (!keys.length) return changed
      ops.remove(keys)
      return { ok: true, message: keys.length === 1 ? 'Removed 1 song' : `Removed ${keys.length} songs` }
    }
    case 'clear':
      ops.clearUpcoming()
      return { ok: true, message: 'Up next cleared' }
    case 'shuffle':
      ops.shuffle()
      return { ok: true, message: 'Shuffled' }
    case 'unshuffle':
      ops.unshuffle()
      return { ok: true, message: 'Back in order' }
    case 'repeat':
      if (command.mode !== 'off' && command.mode !== 'all' && command.mode !== 'one') return { ok: false, message: 'Repeat is off, all or one' }
      ops.setRepeat(command.mode)
      return { ok: true, message: `Repeat ${command.mode}` }
    default:
      return { ok: false, message: `Unknown queue edit ${command.action}` }
  }
}

/**
 * Whether a report must go now: what a remote shows changed (not just the position moving on), or
 * the position is off from where the last report has it by more than 3 s (a seek).
 */
export function reportDue(last: { key: string; position: number; at: number; paused: boolean } | null, key: string, position: number, now = Date.now()): boolean {
  if (!last || last.key !== key) return true
  const expected = last.position + (last.paused ? 0 : (now - last.at) / 1000)
  return Math.abs(expected - position) > 3
}

/** Pages outside the signed-in shell (web layout 'bare'). */
const BARE = ['/connect', '/sign-in', '/profiles']

/** The video player's page, `/play/[file]` (not `/playlists`). */
export const onVideoPlayer = (pathname: string) => pathname.startsWith('/play/')

/** Holding Play/Pause speaks a command: signed in, in the shell, and not in the video player (Play/Pause is its own). */
export const listensOnHold = (signedIn: boolean, pathname: string) => signedIn && !BARE.includes(pathname) && !onVideoPlayer(pathname)

/**
 * What a held arrow does: Down closes the full player or focuses the bar's Play/Pause (in the sidebar, it
 * focuses the next section: `section`), Right opens the queue, Left focuses the sidebar.
 */
export type HoldAct = 'close' | 'focus' | 'queue' | 'sidebar' | 'section'
/** A held arrow under way: what its start did, and when (a hold whose end never came is forgotten after 5 s). */
export type Hold = { act: HoldAct | 'none'; at: number } | null

/**
 * A held arrow (MusicPlayer, Sidebar): at its start it does what `decide` says (null: nothing here); at its
 * end, what it focused is focused again, should the held arrow have moved focus on. One hold acts once:
 * react-native-tvos and HeldArrows.swift may both report it.
 */
export function holdArrow(hold: Hold, keyAction: number | undefined, decide: () => HoldAct | null, now = Date.now()): { hold: Hold; act?: HoldAct } {
  if (keyAction === 0) {
    if (hold && now - hold.at < 5000) return { hold }
    const act = decide()
    return { hold: { act: act ?? 'none', at: now }, act: act ?? undefined }
  }
  if (keyAction === 1) return { hold: null, act: hold?.act === 'focus' || hold?.act === 'sidebar' || hold?.act === 'section' ? hold.act : undefined }
  // A recognizer cancelled (the other one carries on): nothing changes.
  return { hold }
}

/** What a remote shows of what plays (not the position): a report goes when it changes. */
export const playingKey = (now: Now | null) => (now ? [now.kind, now.ref, now.title, now.paused, Math.round(now.duration), !!now.next, !!now.previous].join('|') : '')
