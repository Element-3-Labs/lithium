import { unwrap } from '../api'
import type { AppCommand, AppPlaying, Command, Ctx, Target } from './types'

const GROUP = 'Playback'
const REPEAT_NEXT: Record<string, string> = { off: 'all', all: 'one', one: 'off' }
const REPEAT_WORD: Record<string, string> = { off: 'off', all: 'all', one: 'one song' }

/** `s-<server>-<id>` references. */
export function parseRef(ref: string): { server: string; id: number } | null {
  const match = /^s-(.+)-(\d+)$/.exec(ref)
  return match ? { server: match[1]!, id: Number(match[2]) } : null
}

/** Where playback is now (seconds): the report's position, moved on by the time since, unless paused. */
export const positionNow = (p: AppPlaying, now = Date.now()) => Math.max(0, p.position + (p.paused ? 0 : (now - p.at) / 1000))

/** The player's commands for what plays in `app`, labelled as the app's own music commands are. */
export function playbackCommands(ctx: Ctx, playing: AppPlaying | null): Command[] {
  const app = ctx.app
  if (!app || !playing) return []
  const music = playing.kind === 'music'
  const queued = music && playing.index != null ? (playing.queue ?? []).length : 0
  const cmd = (id: string, label: string, icon: Command['icon'], command: AppCommand, hint?: string): Command => ({
    id: `playback:${id}`,
    group: GROUP,
    label,
    hint,
    icon,
    closes: true,
    run: () => app.send(command),
  })
  const repeat = playing.repeat ?? 'off'
  const next = REPEAT_NEXT[repeat] ?? 'all'
  const what = music ? ' music' : ''
  return [
    playing.paused
      ? cmd('toggle', `Play${what}`, 'play', { type: 'player', command: 'toggle' }, playing.title)
      : cmd('toggle', `Pause${what}`, 'pause', { type: 'player', command: 'toggle' }, playing.title),
    ...(playing.can?.next ? [cmd('next', music ? 'Next track' : 'Next', 'next', { type: 'player', command: 'next' })] : []),
    ...(playing.can?.previous ? [cmd('previous', music ? 'Previous track' : 'Previous', 'previous', { type: 'player', command: 'previous' })] : []),
    ...(music
      ? [
          cmd('repeat', `Repeat ${REPEAT_WORD[next]}`, 'repeat', { type: 'queue', action: 'repeat', mode: next }),
          cmd('shuffle', playing.shuffled ? 'Shuffle off' : 'Shuffle on', 'shuffle', { type: 'queue', action: playing.shuffled ? 'unshuffle' : 'shuffle' }),
        ]
      : []),
    cmd('louder', 'Louder', 'louder', { type: 'player', command: 'louder' }),
    cmd('softer', 'Softer', 'softer', { type: 'player', command: 'softer' }),
    ...(queued > 1 ? [queueCommand(ctx, app, playing)] : []),
    ...(queued > (playing.index ?? 0) + 1 ? [cmd('clear', 'Clear the rest of the queue', 'clear', { type: 'queue', action: 'clear' })] : []),
    moveCommand(ctx, app, playing),
    cmd('stop', 'Stop', 'stop', { type: 'player', command: 'stop' }),
  ]
}

/** The queue's songs, each to play, play next or remove. */
function queueCommand(ctx: Ctx, app: Target, playing: AppPlaying): Command {
  return {
    id: 'playback:queue',
    group: GROUP,
    label: 'Queue',
    hint: `${(playing.queue ?? []).length} songs`,
    icon: 'queue',
    open: async () => {
      const now = (await app.playing()) ?? playing
      const queue = now.queue ?? []
      const titles = await songTitles(ctx, queue)
      const at = now.index ?? 0
      return queue.map((ref, index): Command => {
        const song = titles.get(ref)
        const label = song?.title ?? 'A song'
        return {
          id: `queue:${index}:${ref}`,
          group: index < at ? 'Played' : index === at ? 'Now playing' : 'Up next',
          label,
          hint: song?.artist ?? undefined,
          icon: 'music',
          open:
            index === at
              ? undefined
              : async () => [
                  { id: 'jump', group: label, label: 'Play this', icon: 'play', closes: true, run: () => app.send({ type: 'player', command: 'jump', index }) },
                  ...(index > at + 1 ? [{ id: 'next', group: label, label: 'Play next', icon: 'top' as const, closes: true, run: () => app.send({ type: 'queue', action: 'move', index, to: at + 1, refs: [ref] }) }] : []),
                  { id: 'remove', group: label, label: 'Remove from the queue', icon: 'remove', closes: true, run: () => app.send({ type: 'queue', action: 'remove', refs: [ref] }) },
                ],
        }
      })
    },
  }
}

/** Titles and artists of queued songs, asked of their server (one request). */
async function songTitles(ctx: Ctx, refs: string[]): Promise<Map<string, { title: string; artist?: string | null }>> {
  const parsed = refs.map(parseRef)
  const server = ctx.servers.find((s) => s.key === parsed.find(Boolean)?.server)
  if (!server) return new Map()
  const ids = parsed.flatMap((r) => (r && r.server === server.key ? [r.id] : []))
  const found = await unwrap(server.api.POST('/api/v1/items/playable', { body: { ids } })).catch(() => [])
  return new Map(found.map((song) => [`s-${server.key}-${song.id}`, { title: song.title, artist: song.artist }]))
}

/** Moves what plays to another of the person's apps: the same queue and second there, then stops here. */
function moveCommand(ctx: Ctx, app: Target, playing: AppPlaying): Command {
  const server = ctx.servers.find((s) => s.key === app.server)
  return {
    id: 'playback:move',
    group: GROUP,
    label: 'Move playback',
    hint: 'To another device',
    icon: 'devices',
    open: async () => {
      if (!server) return []
      const apps = await unwrap(server.api.GET('/api/v1/apps'))
      return apps
        .filter((a) => a.mine && !a.this_app && a.id !== app.id)
        .map(
          (other): Command => ({
            id: `move:${other.id}`,
            group: 'Move playback to',
            label: other.device,
            icon: 'devices',
            closes: true,
            run: async () => {
              const now = (await app.playing()) ?? playing
              // Music takes its queue along; a video opens there and resumes where it was saved.
              const command: AppCommand =
                now.kind === 'music' && now.index != null && now.queue?.length
                  ? { type: 'play', items: now.queue, index: now.index, position: positionNow(now) }
                  : { type: 'navigate', path: `/title/${now.ref}?do=play` }
              const result = await unwrap(server.api.POST('/api/v1/apps/{id}/command', { params: { path: { id: other.id } }, body: command }))
              if (!result.ok) throw new Error(result.message ?? `${other.device} couldn’t play it`)
              await app.send({ type: 'player', command: 'stop' }).catch(() => undefined)
              return `Playing on ${other.device}`
            },
          }),
        )
    },
  }
}
