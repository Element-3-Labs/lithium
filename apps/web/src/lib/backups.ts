import type { Schemas } from '@lithium/api-client'

export type Parts = Schemas['BackupParts']
export type Schedule = Schemas['BackupSchedule']

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const hour = (h: number) => `${String(h).padStart(2, '0')}:00`

/** "Every day at 03:00", "Every Wednesday at 23:00", "Off". */
export function scheduleText(s: Schedule): string {
  if (s.every === 'off') return 'Off'
  return `${s.every === 'daily' ? 'Every day' : `Every ${WEEKDAYS[s.weekday]}`} at ${hour(s.hour)}`
}

/** A local `YYYY-MM-DDTHH:MM:SS` (the server's time) as "today at 03:00", "tomorrow at 03:00", "Wednesday at 23:00", "8 Dec at 03:00". */
export function whenText(local: string, now = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(local)
  if (!m) return local
  const at = `at ${m[4]}`
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000)
  if (days === 0) return `today ${at}`
  if (days === 1) return `tomorrow ${at}`
  if (days > 1 && days < 7) return `${WEEKDAYS[(day.getDay() + 6) % 7]} ${at}`
  return `${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${at}`
}

/** Where backups go, in words: the data folder, a share, a folder's last two names, or a service and its host. */
export function whereText(destination: Schemas['BackupDestination'], defaultFolder: string): string {
  const host = (url: string) => /^\w+:\/\/([^/:]+)/.exec(url)?.[1] ?? url
  switch (destination.kind) {
    case 's3':
      return `${destination.bucket} on ${host(destination.endpoint)}`
    case 'webdav':
      return `WebDAV on ${host(destination.url)}`
    case 'sftp':
      return `SFTP on ${destination.host}`
  }
  const path = destination.path
  if (path === defaultFolder) return 'The server’s data folder'
  const share = /^smb:\/\/([^/]+)\/(.+)$/i.exec(path)
  if (share?.[2]) return `${share[1]} · ${share[2].replace(/\/+$/, '').split('/').join(' / ')} (network share)`
  return path.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || path
}

/** The data-folder part each optional part is (see `GET /server/backups/settings` sizes). */
export const PART_FOLDERS: Record<Exclude<keyof Parts, 'history'>, string> = {
  subtitles: 'subtitles',
  torrents: 'torrents',
  artwork: 'images',
  thumbnails: 'thumbnails',
}

/** Bytes a part takes now, when known. */
export function partBytes(sizes: Schemas['StoragePart'][], part: keyof Parts): number | null {
  if (part === 'history') return null
  return sizes.find((s) => s.name === PART_FOLDERS[part])?.bytes ?? 0
}

/** "Sunday 7 December, 03:00", from a backup's file name (its date and time), else its modified time. */
export function backupDate(file: Pick<Schemas['BackupFile'], 'name' | 'modified'>): Date | null {
  const m = /-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})\.zip$/.exec(file.name)
  if (m) {
    const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number]
    return new Date(Date.UTC(y, mo - 1, d, h, mi, s))
  }
  return file.modified ? new Date(file.modified) : null
}
