import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { deviceName } from './connection'
import { flushProgress } from './offline/progress'
import { api, patchServer, servers, type ServerEntry } from './servers'
import { hold } from './userSync'

/**
 * Profiles of an account: the person who signs in to the servers (the holder) and their family's
 * profiles, each with their own play state, settings, libraries and age limit. A profile has the
 * same uid on every server of the holder; its libraries are chosen per server.
 */

export type Profile = Schemas['Profile']
/** One of the family, as every signed-in server knows them: `on` holds each server's copy. */
export type Member = Profile & { on: Record<string, Profile> }

/** The servers this device is signed in to. */
const signedIn = () => servers.get().filter((s): s is ServerEntry & { user: NonNullable<ServerEntry['user']> } => !!s.user)

/**
 * Merges each server's family, the holder first: profiles by uid, and the holder as one (their
 * account has its own uid on each server).
 */
export function merge(lists: Record<string, Profile[]>): Member[] {
  const members = new Map<string, Member>()
  for (const [key, list] of Object.entries(lists)) {
    for (const profile of list) {
      const id = profile.holder ? '' : profile.uid
      const member = members.get(id) ?? { ...profile, on: {} }
      member.on[key] = profile
      members.set(id, member)
    }
  }
  return [...members.values()].sort((a, b) => Number(b.holder) - Number(a.holder))
}

/** Whether `member` is who is signed in now. */
export const isCurrent = (member: Member, user: { uid: string; profile_of?: number | null } | null) =>
  !!user && (user.profile_of == null ? member.holder : member.uid === user.uid)

/** The family, from every signed-in server (a server that doesn't answer is left out). */
export async function family(): Promise<Member[]> {
  // In the servers' order: the first one's holder uid names the holder.
  const lists = await Promise.all(signedIn().map(async (s) => [s.key, await unwrap(api(s.key).GET('/api/v1/me/profiles'), false).catch((): Profile[] => [])] as const))
  return merge(Object.fromEntries(lists))
}

/** Whether this device is in a profile (not the holder): the profile's uid, else `''`. */
export function person(): string {
  const user = signedIn()[0]?.user
  return user?.profile_of != null ? user.uid : ''
}

/** What this device keeps for whoever is in: each one finds their own again. */
const PER_PERSON = ['lithium-queue', 'lithium-last-page']

function swapDeviceState(from: string, to: string) {
  for (const key of PER_PERSON) {
    try {
      const mine = localStorage.getItem(key)
      if (mine === null) localStorage.removeItem(`${key} ${from}`)
      else localStorage.setItem(`${key} ${from}`, mine)
      const theirs = localStorage.getItem(`${key} ${to}`)
      if (theirs === null) localStorage.removeItem(key)
      else localStorage.setItem(key, theirs)
    } catch {
      // Storage off: nothing was kept anyway.
    }
  }
}

/**
 * Opens `member` (a profile, or the holder) on every signed-in server, with its PIN when it has
 * one. Throws `wrong` on a refused PIN (nothing changed). A server it can't be opened on is signed
 * out, so the device is never someone else there. The app reloads afterwards.
 */
export function enter(member: Member, pin?: string): Promise<void> {
  return hold(() => open(member, pin))
}

async function open(member: Member, pin?: string): Promise<void> {
  const list = signedIn()
  if (!list.length) throw new Error('Sign in to a server first.')
  const before = list[0]!.user.uid
  // The previous person's plays made offline go out under their name first.
  await flushProgress().catch(() => {})
  let opened = 0
  for (const s of list) {
    const uid = member.on[s.key]?.uid ?? member.uid
    const { data, response } = await api(s.key)
      .POST('/api/v1/me/profiles/{uid}/session', { params: { path: { uid } }, body: { pin: pin ?? null, device_name: deviceName() } })
      .catch(() => ({ data: undefined, response: { ok: false, status: 0 } as Response }))
    if (data) {
      patchServer(s.key, { token: s.url === '' ? null : data.token, user: data.user })
      opened++
      continue
    }
    if (!opened && response.status === 401) throw new Error('wrong')
    if (!opened && response.status === 429) throw new Error('Too many tries: wait a few minutes.')
    if (!opened && response.status !== 404) throw new Error(`${s.name || 'The server'} can’t be reached.`)
    // Not theirs here, or refused after another server opened it: signed out here.
    await api(s.key)
      .POST('/api/v1/auth/logout')
      .catch(() => {})
    patchServer(s.key, { token: null, user: null })
  }
  if (!opened) throw new Error('This profile isn’t on your servers yet.')
  swapDeviceState(before, member.uid)
}

export type Draft = { display_name: string; max_age: number | null; requests: boolean; pin?: string }

/**
 * Saves profile `uid` on every server the holder is signed in to, with that server's libraries
 * (`libraries[key]`, none when missing). `pin`: a new one, `''` none, missing unchanged. Throws
 * with the servers that refused, after saving on the others.
 */
export async function saveProfile(uid: string, draft: Draft, libraries: Record<string, number[]>, password: string): Promise<void> {
  const failed: string[] = []
  for (const s of signedIn()) {
    const { response } = await api(s.key)
      .PUT('/api/v1/me/profiles/{uid}', { params: { path: { uid } }, body: { ...draft, library_ids: libraries[s.key] ?? [], password } })
      .catch(() => ({ response: { ok: false, status: 0 } as Response }))
    if (response.status === 403) throw new Error(`That isn’t your password on ${s.name || 'this server'}.`)
    if (!response.ok) failed.push(s.name || 'a server')
  }
  if (failed.length) throw new Error(`Saved, but not on ${failed.join(', ')}: it gets there when your data is copied next.`)
}

/** Removes profile `uid`, with its history, from every server of the holder. */
export async function removeProfile(uid: string, password: string): Promise<void> {
  for (const s of signedIn()) {
    const { response } = await api(s.key)
      .DELETE('/api/v1/me/profiles/{uid}', { params: { path: { uid } }, body: { password } })
      .catch(() => ({ response: { ok: false, status: 0 } as Response }))
    if (response.status === 403) throw new Error(`That isn’t your password on ${s.name || 'this server'}.`)
  }
}
