import type { Limits } from '@lithium/core'
import type { ApiClient, Schemas } from '@lithium/api-client'

/**
 * The account holder's family across the servers in use (web lib/profiles.ts): a profile has the
 * same uid on every server of the holder; its libraries are chosen per server.
 */

export type Profile = Schemas['Profile']
/** One of the family, as every server in use knows them: `on` holds each server's copy. */
export type Member = Profile & { on: Record<string, Profile> }
/** The servers in use, by key and name, in order, and a server's client. */
export type Servers = { list: { key: string; name: string }[]; apiFor: (key: string) => ApiClient }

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

/** A member's libraries, on every server. */
export const libraryCount = (member: Member) => Object.values(member.on).reduce((n, p) => n + p.library_ids.length, 0)

/** The family, from every server in use (a server that doesn't answer is left out). */
export async function family({ list, apiFor }: Servers): Promise<Member[]> {
  const lists = await Promise.all(list.map(async (s) => [s.key, (await apiFor(s.key).GET('/api/v1/me/profiles').catch(() => null))?.data ?? []] as const))
  return merge(Object.fromEntries(lists))
}

export type Draft = { display_name: string; max_age: number | null; requests: boolean; pin?: string } & Partial<Limits>

/**
 * Saves profile `uid` on every server in use, with that server's libraries (`libraries[key]`, none
 * when missing). `pin`: a new one, `''` none, missing unchanged. Throws with the servers that
 * refused, after saving on the others.
 */
export async function saveProfile({ list, apiFor }: Servers, uid: string, draft: Draft, libraries: Record<string, number[]>): Promise<void> {
  const failed: string[] = []
  for (const s of list) {
    const ok = await apiFor(s.key)
      .PUT('/api/v1/me/profiles/{uid}', { params: { path: { uid } }, body: { ...draft, library_ids: libraries[s.key] ?? [] } })
      .then(({ response }) => response.ok, () => false)
    if (!ok) failed.push(s.name || 'a server')
  }
  if (failed.length) throw new Error(`Saved, but not on ${failed.join(', ')}: it gets there when your data is copied next.`)
}

/** Removes profile `uid`, with its history, from every server in use. */
export async function removeProfile({ list, apiFor }: Servers, uid: string, password: string): Promise<void> {
  for (const s of list) {
    const status = await apiFor(s.key)
      .DELETE('/api/v1/me/profiles/{uid}', { params: { path: { uid } }, body: { password } })
      .then(({ response }) => response.status, () => 0)
    if (status === 403) throw new Error(`That isn’t your password on ${s.name || 'this server'}.`)
  }
}
