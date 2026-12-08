import type { Schemas } from '@lithium/api-client'

/** Words for each notification the server knows (keys from `GET /me/notifications`). */
export const NOTIFICATIONS: Record<string, { label: string; hint: string }> = {
  'request.decided': { label: 'Request accepted or declined', hint: 'An admin answered what you asked for.' },
  'request.available': { label: 'Request available', hint: 'What you asked for has arrived.' },
  'episode.new': { label: 'New episode', hint: 'A new episode of a show you watched lately or asked for.' },
  'library.new': { label: 'New in libraries', hint: 'New titles after a scan, one summary per library.' },
  'shared.with_you': { label: 'Shared with you', hint: 'Someone shared a playlist with you.' },
  'request.new': { label: 'New request', hint: 'Someone asked for a title.' },
  'download.done': { label: 'Download done', hint: 'A download was imported.' },
  'download.failed': { label: 'Download failed', hint: 'A download failed or got stuck.' },
  'server.problem': { label: 'Server problem', hint: 'A scan or sync failed, a share went offline, or storage is almost full.' },
  'update.available': { label: 'Update available', hint: 'A newer Lithium is out.' },
}

export const notificationLabel = (key: string) => NOTIFICATIONS[key]?.label ?? key

/** The notifications a page lists: everyone's, then the admins' (only for admins). */
export function notificationGroups(kinds: Schemas['NotificationKind'][], admin: boolean) {
  return {
    everyone: kinds.filter((k) => !k.admin),
    admins: admin ? kinds.filter((k) => k.admin) : [],
  }
}
