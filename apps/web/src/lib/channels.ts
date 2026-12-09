import { withScheme } from '@lithium/core'
import type { Schemas } from '@lithium/api-client'

export { NOTIFICATIONS, notificationGroups as groups, notificationLabel as label } from '@lithium/core'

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

export type Kind = 'telegram' | 'discord' | 'slack' | 'email' | 'ntfy' | 'webhook' | 'whatsapp' | 'device'

/** `group`: picked among the linked WhatsApp number's groups. */
type Field = { name: 'secret' | 'chat_id' | 'address' | 'topic' | 'server' | 'phone' | 'group'; label: string; placeholder?: string; secret?: boolean; optional?: boolean; advanced?: boolean }

/** Each kind of channel: its fields and how to get them. */
export const KINDS: { kind: Kind; label: string; how: string; fields: Field[] }[] = [
  {
    kind: 'device',
    label: 'This device',
    how: 'Your system shows them while Lithium runs here.',
    fields: [],
  },
  {
    kind: 'telegram',
    label: 'Telegram',
    how: 'Create a bot with @BotFather and copy its token. Send your bot a message, then get your chat id from @userinfobot.',
    fields: [
      { name: 'secret', label: 'Bot token', placeholder: '123456:ABC…', secret: true },
      { name: 'chat_id', label: 'Chat id', placeholder: '123456789 or @channel' },
    ],
  },
  {
    kind: 'discord',
    label: 'Discord',
    how: 'In a channel’s settings: Integrations, Webhooks, New Webhook, then Copy Webhook URL.',
    fields: [{ name: 'secret', label: 'Webhook URL', placeholder: 'https://discord.com/api/webhooks/…', secret: true }],
  },
  {
    kind: 'slack',
    label: 'Slack',
    how: 'Create a Slack app with Incoming Webhooks turned on, add a webhook to a channel, and copy its URL.',
    fields: [{ name: 'secret', label: 'Webhook URL', placeholder: 'https://hooks.slack.com/services/…', secret: true }],
  },
  {
    kind: 'email',
    label: 'Email',
    how: 'Sent through the server’s email, set by an admin.',
    fields: [{ name: 'address', label: 'Your address', placeholder: 'you@example.com' }],
  },
  {
    kind: 'ntfy',
    label: 'ntfy',
    how: 'Pick a topic name hard to guess, and subscribe to it in the ntfy app.',
    fields: [
      { name: 'topic', label: 'Topic', placeholder: 'lithium-a7f3k2' },
      { name: 'server', label: 'Server', placeholder: 'https://ntfy.sh', optional: true, advanced: true },
      { name: 'secret', label: 'Access token', secret: true, optional: true, advanced: true },
    ],
  },
  {
    kind: 'whatsapp',
    label: 'WhatsApp',
    how: 'Sent from the WhatsApp number the server’s admin linked, to yours.',
    fields: [{ name: 'phone', label: 'Your number', placeholder: '+41 79 123 45 67' }],
  },
  {
    kind: 'webhook',
    label: 'Webhook',
    how: 'Lithium posts JSON to it: {key, title, body, link}. Home Assistant, n8n and others take it.',
    fields: [{ name: 'secret', label: 'URL', placeholder: 'https://…', secret: true }],
  },
]

export const kindOf = (kind: string) => KINDS.find((k) => k.kind === kind)

/** The kinds a server channel can be: not "this device"; WhatsApp posts in a group. */
export const SERVER_KINDS: typeof KINDS = KINDS.filter((k) => k.kind !== 'device').map((k) =>
  k.kind === 'whatsapp' ? { ...k, how: 'Posts in one of the linked number’s groups.', fields: [{ name: 'group', label: 'Group' }] } : k,
)

export const serverKindOf = (kind: string) => SERVER_KINDS.find((k) => k.kind === kind)

/** A phone number in international format (`+41 79 123 45 67`, `0041…`) as `+` and its digits; `null` if it isn't one. */
export function phoneNumber(input: string): string | null {
  const text = input.trim()
  const rest = text.startsWith('+') ? text.slice(1) : text.startsWith('00') ? text.slice(2) : null
  const digits = rest?.replace(/[\s.()-]/g, '')
  return digits && /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null
}

/** A channel's choice for one notification: as the person's switch, or on or off here. */
export type Override = 'same' | 'on' | 'off'

export const overrideOf = (overrides: Record<string, boolean>, key: string): Override =>
  overrides[key] === undefined ? 'same' : overrides[key] ? 'on' : 'off'

/** The overrides with `key` set to `choice` ("same" removes it). */
export function withOverride(overrides: Record<string, boolean>, key: string, choice: Override): Record<string, boolean> {
  const next = { ...overrides }
  if (choice === 'same') delete next[key]
  else next[key] = choice === 'on'
  return next
}

export type Form = Partial<Record<Field['name'], string>> & { name?: string }

const config = (form: Form): Schemas['ChannelConfig'] => {
  const out: Schemas['ChannelConfig'] = {}
  for (const name of ['chat_id', 'address', 'topic', 'server', 'phone', 'group'] as const) {
    const value = form[name]?.trim()
    // A number not in international format goes as typed: the server says what's wrong.
    if (value) out[name] = name === 'server' ? withScheme(value) : name === 'phone' ? (phoneNumber(value) ?? value) : value
  }
  return out
}

/** The secret as saved: a webhook's address gets its scheme (`hooks.slack.com/…` → `https://…`). */
const secretOf = (kind: string, form: Form) => {
  const secret = form.secret?.trim()
  return secret && ['discord', 'slack', 'webhook'].includes(kind) ? withScheme(secret) : secret
}

/** `POST /me/channels` for a new channel of `kind`. */
export function newChannel(kind: Kind, form: Form): Schemas['NewChannel'] {
  const secret = secretOf(kind, form)
  return { kind, name: form.name?.trim() || null, config: config(form), ...(secret ? { secret } : {}) }
}

/** `PATCH /me/channels/{id}` from the edit form: a blank secret keeps the saved one. */
export function channelChange(kind: string, form: Form): Schemas['ChannelChange'] {
  const secret = secretOf(kind, form)
  return { name: form.name?.trim() || undefined, config: config(form), ...(secret ? { secret } : {}) }
}
