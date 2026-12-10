import { CHANNEL_KINDS } from '@lithium/core'

export {
  NOTIFICATIONS,
  notificationGroups as groups,
  notificationLabel as label,
  CHANNEL_KINDS as KINDS,
  channelKind as kindOf,
  channelChange,
  newChannel,
  overrideOf,
  phoneNumber,
  withOverride,
  type ChannelForm as Form,
  type ChannelKind as Kind,
  type ChannelOverride as Override,
} from '@lithium/core'

/** The same, as a server channel posts them: to everyone it reaches, never naming who asked. */
export const SERVER_HINTS: Record<string, string> = {
  'request.available': 'A requested title arrived (without who asked).',
  'episode.new': 'New episodes, one post per show.',
  'library.new': 'New titles after a scan, one post per library.',
  'request.new': 'Someone asked for a title.',
  'download.done': 'A download was imported.',
  'download.failed': 'A download failed or got stuck.',
  'server.problem': 'A scan or sync failed, a share went offline, or storage is almost full.',
  'update.available': 'A newer Lithium is out.',
}

/** The kinds a server channel can be: not "this device"; WhatsApp posts in a group. */
export const SERVER_KINDS: typeof CHANNEL_KINDS = CHANNEL_KINDS.filter((k) => k.kind !== 'device').map((k) =>
  k.kind === 'whatsapp' ? { ...k, how: 'Posts in one of the linked number’s groups.', fields: [{ name: 'group', label: 'Group' }] } : k,
)

export const serverKindOf = (kind: string) => SERVER_KINDS.find((k) => k.kind === kind)

