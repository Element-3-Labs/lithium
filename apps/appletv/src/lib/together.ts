import type { ApiClient } from '@lithium/api-client'
import { followGroup, type TogetherGroup, togetherCode, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { useEffect, useRef } from 'react'
import { createStore } from './store'

/** Watch together on the Apple TV (web lib/together.ts): the group this TV is in. */
export interface Together {
  server: string
  me: string
  group: TogetherGroup
  api: ApiClient
}

export const together = createStore<Together | null>(null)
/** An invite waiting for an answer (its dialog), or the "Join a group" dialog (`code` empty). */
export const togetherAsk = createStore<{ server: string; code: string; title: string; from: string } | null>(null)

/** Leaves the group this TV is in. */
export async function leaveTogether() {
  const current = together.get()
  if (!current) return
  together.set(null)
  await current.api.POST('/api/v1/together/{code}/leave', { params: { path: { code: current.group.code } }, body: {} }).catch(() => {})
}

/** Plays the group's title from where the group is. */
async function playGroup(server: string, api: ApiClient, group: TogetherGroup) {
  const detail = await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id: group.item_id } } }))
  const file = detail.files[0]
  if (!file) throw new Error('This title has no file to play here.')
  router.push({ pathname: '/play/[file]', params: { file: String(file.id), server, item: String(detail.id), start: String(group.position), title: detail.title } })
}

/** Starts a group on `itemId` from `position` and plays it. */
export async function startTogether(server: string, api: ApiClient, itemId: number, position: number): Promise<TogetherGroup> {
  await leaveTogether()
  const { group, me } = await unwrap(api.POST('/api/v1/together', { body: { item_id: itemId, position } }))
  together.set({ server, me, group, api })
  await playGroup(server, api, group)
  return group
}

/** Joins the group of `typed` code through the servers `order` (the first one first), and plays it. */
export async function joinTogether(typed: string, order: { key: string; api: ApiClient }[]) {
  const code = togetherCode(typed)
  let refusal: unknown = null
  for (const { key, api } of order) {
    try {
      const { group, me } = await unwrap(api.POST('/api/v1/together/join', { body: { code } }))
      if (together.get()?.group.code !== code) await leaveTogether()
      together.set({ server: key, me, group, api })
      return await playGroup(key, api, group)
    } catch (e) {
      refusal ??= e
      if ((e as { status?: number }).status !== 404) break
    }
  }
  throw refusal
}

/** Takes in an event about this TV's group: whether it ended. */
export function onTogetherEvent(type: string, data: Record<string, unknown>, server: string): boolean {
  const current = together.get()
  if (!current || current.server !== server || data.code !== current.group.code) return false
  if (type === 'together.ended') {
    together.set(null)
    return true
  }
  const group = data as unknown as TogetherGroup
  if (type === 'together' && group.version > current.group.version) together.set({ ...current, group })
  return false
}

async function change(body: { playing?: boolean; position?: number; buffering?: boolean }) {
  const current = together.get()
  if (!current) return
  const result = await current.api.POST('/api/v1/together/{code}', { params: { path: { code: current.group.code } }, body })
  const now = together.get()
  if (result.data && now?.group.code === current.group.code && result.data.group.version > now.group.version) together.set({ ...now, group: result.data.group })
}

export interface TogetherControl {
  play: () => void
  pause: () => void
  seek: (seconds: number) => void
  paused: () => boolean
  position: () => number
}

/** The player's side of its title's group (web `useTogetherSync`). */
export function useTogetherSync(server: string | null | undefined, itemId: number, control: TogetherControl) {
  const current = together.use()
  const active = current && current.server === server && current.group.item_id === itemId ? current : null
  const latest = useRef(control)
  latest.current = control
  const applyingUntil = useRef(0)
  const buffering = useRef(false)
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
  return {
    active,
    playing(playing: boolean) {
      if (active) void change({ playing, position: latest.current.position() })
    },
    seeked(position: number) {
      if (active && Date.now() > applyingUntil.current) void change({ playing: !latest.current.paused(), position })
    },
    buffering(now: boolean) {
      if (!active || buffering.current === now) return
      buffering.current = now
      void change({ buffering: now })
      if (!now) follow()
    },
  }
}
