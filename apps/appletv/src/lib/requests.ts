import type { Schemas } from '@lithium/api-client'
import { colors } from '@/theme'

type User = Pick<Schemas['User'], 'role' | 'requests'>
const ADMIN = ['owner', 'admin']

/** Whether the person may ask for titles on this server (admins always may), web lib/requests.ts. */
export const canRequest = (user: User | null | undefined) => !!user && (ADMIN.includes(user.role) || user.requests !== 'none')
/** Whether what they ask for is added at once, without an admin's answer. */
export const addsDirectly = (user: User | null | undefined) => !!user && (ADMIN.includes(user.role) || user.requests === 'auto')

export type RequestKind = 'movie' | 'show' | 'album' | 'artist'
export const REQUEST_KINDS: { value: RequestKind; label: string; noun: string }[] = [
  { value: 'movie', label: 'Movies', noun: 'movie' },
  { value: 'show', label: 'Shows', noun: 'show' },
  { value: 'album', label: 'Albums', noun: 'album' },
  { value: 'artist', label: 'Artists', noun: 'artist' },
]

/** What each state means to the requester, and its colour. */
export const REQUEST_STATE: Record<Schemas['RequestState'], { label: string; color: string }> = {
  pending: { label: 'Waiting for an answer', color: colors.warning },
  accepted: { label: 'Accepted, looking for it', color: colors.info },
  downloading: { label: 'Downloading', color: colors.info },
  available: { label: 'Available', color: colors.success },
  refused: { label: 'Refused', color: colors.danger },
}
