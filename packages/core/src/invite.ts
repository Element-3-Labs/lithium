import { plural } from './format'

/** The page someone opens to accept an invite, on this server's own address. */
export function inviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/join/${encodeURIComponent(code)}`
}

/** "Expires in 6 days", "Expires in 5 h", "Expired" */
export function expiresIn(iso: string, now = Date.now()): string {
  const hours = (Date.parse(iso) - now) / 3_600_000
  if (hours <= 0) return 'Expired'
  if (hours < 1) return 'Expires in less than an hour'
  if (hours < 24) return `Expires in ${Math.floor(hours)} h`
  return `Expires in ${plural(Math.round(hours / 24), 'day')}`
}
