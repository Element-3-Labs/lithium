import { followGroup, type TogetherGroup, togetherCode, unwrap } from '@lithium/core'
import { useEffect, useRef } from 'react'
import { api, inUse, servers } from './servers'
import { createStore } from './store'

/** The group this device is in: on which server, as which member. */
export interface Together {
  server: string
  me: string
  group: TogetherGroup
}

export const together = createStore<Together | null>(null)
/** The "Join a group" dialog. */
export const joinTogetherOpen = createStore(false)
/** A group just joined: its title's page plays it on opening. */
export const togetherOpen = createStore<{ server: string; itemId: number } | null>(null)

type TogetherJoined = { group: TogetherGroup; me: string }

const joined = (server: string, { group, me }: TogetherJoined): Together => {
  const next = { server, me, group }
  together.set(next)
  return next
}

/** Starts a group on title `itemId` of `server`, at `position`, leaving any other one. */
export async function startTogether(server: string, itemId: number, position: number): Promise<Together> {
  await leaveTogether()
  return joined(server, await unwrap(api(server).POST('/api/v1/together', { body: { item_id: itemId, position } })))
}

/**
 * Joins the group of `typed` code: through `server` first, then the other signed-in servers (each
 * also looks on the servers it's linked to). Throws the first server's refusal when none has it.
 */
export async function joinTogether(typed: string, server: string): Promise<Together> {
  const code = togetherCode(typed)
  const order = [server, ...servers.get().filter(inUse).map((s) => s.key).filter((k) => k !== server)]
  let refusal: unknown = null
  for (const key of order) {
    try {
      const result = await unwrap(api(key).POST('/api/v1/together/join', { body: { code } }))
      if (together.get()?.group.code !== code) await leaveTogether()
      togetherOpen.set({ server: key, itemId: result.group.item_id })
      return joined(key, result)
    } catch (e) {
      refusal ??= e
      if ((e as { status?: number }).status !== 404) break
    }
  }
  throw refusal
}

export async function leaveTogether() {
  const current = together.get()
  if (!current) return
  together.set(null)
  await api(current.server)
    .POST('/api/v1/together/{code}/leave', { params: { path: { code: current.group.code } }, body: {} })
    .catch(() => {})
}

async function change(body: { playing?: boolean; position?: number; buffering?: boolean }) {
  const current = together.get()
  if (!current) return
  const result = await api(current.server).POST('/api/v1/together/{code}', { params: { path: { code: current.group.code } }, body })
  // Applied in order of versions: a later event may have come first.
  if (result.data && together.get()?.group.code === current.group.code && result.data.group.version > (together.get()?.group.version ?? 0)) {
    together.set({ ...current, group: result.data.group })
  }
}

/** Takes in an event about this device's group (`together`, `together.ended`): whether it ended. */
export function onTogetherEvent(type: string, data: Record<string, unknown>, server: string): 'ended' | null {
  const current = together.get()
  if (!current || current.server !== server || data.code !== current.group.code) return null
  if (type === 'together.ended') {
    together.set(null)
    return 'ended'
  }
  const group = data as unknown as TogetherGroup
  if (type === 'together' && group.version > current.group.version) together.set({ ...current, group })
  return null
}

/** What the player lets the group drive. */
export interface TogetherControl {
  play: () => void
  pause: () => void
  seek: (seconds: number) => void
  paused: () => boolean
  position: () => number
}

/** The player's side of a group on its title: follows the group, and tells it what the person does. */
export function useTogetherSync(server: string | null | undefined, itemId: number | undefined, control: TogetherControl) {
  const current = together.use()
  const active = current && current.server === server && current.group.item_id === itemId ? current : null
  const latest = useRef(control)
  latest.current = control
  /** Changes made to follow the group aren't sent back to it. */
  const applyingUntil = useRef(0)
  const buffering = useRef(false)
  /** When the group's state came: a playing group has moved on since. */
  const receivedAt = useRef(0)
  function follow() {
    if (!active) return
    const c = latest.current
    const moved = active.group.playing && !active.group.waiting ? (Date.now() - receivedAt.current) / 1000 : 0
    const { play, seek } = followGroup({ ...active.group, position: active.group.position + moved }, active.me, { position: c.position() })
    if (seek != null) {
      applyingUntil.current = Date.now() + 1500
      c.seek(seek)
    }
    if (play === c.paused()) {
      if (play) c.play()
      else c.pause()
    }
  }
  useEffect(() => {
    receivedAt.current = Date.now()
    follow()
  }, [active?.group.version, active?.group.code])

  const mine = () => !!active && Date.now() > applyingUntil.current
  return {
    active,
    /** The person played or paused. */
    playing(playing: boolean) {
      if (active) void change({ playing, position: latest.current.position() })
    },
    seeked(position: number) {
      if (mine()) void change({ playing: !latest.current.paused(), position })
    },
    /** The player ran dry (everyone waits), or plays again. */
    buffering(now: boolean) {
      if (!active || buffering.current === now) return
      buffering.current = now
      void change({ buffering: now })
      // Ready again: caught up with where the group is now.
      if (!now) follow()
    },
  }
}
