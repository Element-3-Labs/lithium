import type { Schemas } from '@lithium/api-client'

type User = Schemas['User']

/**
 * A server this TV knows (web lib/servers.ts ServerEntry): each has its own sign-in. Kept free of
 * React Native so it can be checked; `session.tsx` keeps the list and its clients.
 */
export type ServerEntry = {
  /** The server's public key (`/health`): names it in title, library and people addresses. */
  key: string
  url: string
  name: string
  /** The device token from signing in; `null` when signed out. */
  token: string | null
  /** The signed-in account; `null` until `/me` answers (or while the server is down). */
  user: User | null
  /** Turned off on this TV: still signed in, but nothing reads from it until it's turned on. */
  disabled?: boolean
  /** The address the person gave, while `url` is the server's home address (core `findHome`). */
  address?: string
  /** The server's address on the home network, last learned. */
  home?: string
}

/**
 * A server the app uses: signed in and not turned off. Unlike the web, a token is enough: a server
 * that doesn't answer at launch keeps its place (its pages say it's down) instead of asking to sign in.
 */
export const inUse = (s: ServerEntry) => !!s.token && !s.disabled

/** Adds `next`, or replaces the entry with its key (in place). */
export const putServer = (list: ServerEntry[], next: ServerEntry): ServerEntry[] =>
  list.some((s) => s.key === next.key) ? list.map((s) => (s.key === next.key ? next : s)) : [...list, next]

/** Changes part of server `key`'s entry; an unknown key changes nothing. */
export const patchServer = (list: ServerEntry[], key: string, change: Partial<ServerEntry>): ServerEntry[] =>
  list.map((s) => (s.key === key ? { ...s, ...change } : s))

export const removeServer = (list: ServerEntry[], key: string): ServerEntry[] => list.filter((s) => s.key !== key)

/** The primary server (pages about one server, the person's account): the first in use, else the first. */
export const primary = (list: ServerEntry[]): ServerEntry | null => list.find(inUse) ?? list[0] ?? null

/** Server `key`'s entry; an unknown key (an address from before its key was known) is the primary's. */
export const entryFor = (list: ServerEntry[], key: string | null | undefined): ServerEntry | null => list.find((s) => s.key === key) ?? primary(list)

/** Whether server `key` can be turned off: the last one in use stays on (the app would have nothing to show). */
export const canTurnOff = (list: ServerEntry[], key: string) => !list.some((s) => s.key === key && inUse(s)) || list.filter(inUse).length > 1

/** The server to sign in to: the one being added (`adding`), else, with none in use, the first. */
export const signingInto = (list: ServerEntry[], adding: string | null): ServerEntry | null =>
  list.find((s) => s.key === adding) ?? (list.some(inUse) ? null : (list[0] ?? null))

/** The secure store's name for server `key`'s token (its keys allow letters, digits, `.`, `-` and `_`). */
export const tokenKey = (key: string) => `token.${key.replace(/[^A-Za-z0-9._-]/g, '_')}`

/** The list as kept (tokens go in the secure store on their own, users are asked again), with the address the person gave. */
export const serialize = (list: ServerEntry[]) =>
  JSON.stringify(list.map(({ key, url, name, disabled, address, home }) => ({ key, url: address ?? url, name, ...(disabled && { disabled }), ...(home && { home }) })))

/** The kept list, without tokens; a damaged one is empty. */
export function parseServers(saved: string | null): Omit<ServerEntry, 'token' | 'user'>[] {
  try {
    const list = JSON.parse(saved ?? '[]') as unknown
    if (!Array.isArray(list)) return []
    return list
      .filter((s): s is { key: string; url: string; name?: unknown; disabled?: unknown; home?: unknown } => !!s && typeof s.key === 'string' && typeof s.url === 'string' && !!s.key && !!s.url)
      .map((s) => ({
        key: s.key,
        url: s.url,
        name: typeof s.name === 'string' ? s.name : '',
        ...(s.disabled === true && { disabled: true }),
        ...(typeof s.home === 'string' && s.home && { home: s.home }),
      }))
  } catch {
    return []
  }
}
