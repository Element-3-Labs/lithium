import type { Schemas } from '@lithium/api-client'
import { isAdminOf, type ServerEntry } from './servers'

export type RequestKind = 'movie' | 'show' | 'album' | 'artist'

/** Whether the person may ask for titles on this server (admins always may). */
export const canRequest = (server: ServerEntry) => isAdminOf(server) || (!!server.user && server.user.requests !== 'none')

/** Whether what they ask for is added at once, without an admin's answer. */
export const addsDirectly = (server: ServerEntry | undefined) => !!server && (isAdminOf(server) || server.user?.requests === 'auto')

export const REQUEST_KINDS: { value: RequestKind; label: string; noun: string }[] = [
  { value: 'movie', label: 'Movies', noun: 'movie' },
  { value: 'show', label: 'Shows', noun: 'show' },
  { value: 'album', label: 'Albums', noun: 'album' },
  { value: 'artist', label: 'Artists', noun: 'artist' },
]

/** What each state means to the requester, and its color. */
export const REQUEST_STATE: Record<Schemas['RequestState'], { label: string; tone: string }> = {
  pending: { label: 'Waiting for an answer', tone: 'text-warning' },
  accepted: { label: 'Accepted, looking for it', tone: 'text-info' },
  downloading: { label: 'Downloading', tone: 'text-info' },
  available: { label: 'Available', tone: 'text-success' },
  refused: { label: 'Refused', tone: 'text-danger' },
}

export const titlePath = (server: string, itemId: number) => `/title/s-${encodeURIComponent(server)}-${itemId}`
