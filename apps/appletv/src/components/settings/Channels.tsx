import type { Schemas } from '@lithium/api-client'
import { CHANNEL_KINDS, type ChannelForm, type ChannelKind, type ChannelOverride, channelChange, channelKind, notificationLabel, overrideOf, timeAgo, unwrap, withOverride } from '@lithium/core'
import { Bell, Check, ChevronDown, Hash, type LucideIcon, Mail, MessageCircle, MessageSquare, Monitor, Send, Settings2, Webhook } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Switch } from '@/components/Switch'
import { Button, Dialog, Field, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { NewTitleFilters } from './NewTitleFilters'
import { Muted, ToneButton } from './Settings'

type Channel = Schemas['Channel']
type Kind = (typeof CHANNEL_KINDS)[number]

export const ICONS: Record<string, LucideIcon> = { device: Monitor, telegram: Send, discord: MessageSquare, slack: Hash, email: Mail, ntfy: Bell, webhook: Webhook, whatsapp: MessageCircle }

const OVERRIDES: { value: ChannelOverride; label: string }[] = [
  { value: 'same', label: 'As above' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

/** What a channel's New titles choose from, and the person's own (what "As above" means). */
export type NewTitles = { libraries: Pick<Schemas['Library'], 'id' | 'name'>[]; genres: string[]; person: Schemas['Filters'] }

/**
 * A saved secret (web SecretField): dots and "Saved", with Replace; replacing, an empty field (typed
 * with the tvOS keyboard, Siri, or an iPhone's keyboard, which can paste) and Cancel.
 */
function SecretField({ label, value, placeholder, saved, onChange }: { label: string; value: string; placeholder?: string; saved: boolean; onChange: (value: string) => void }) {
  const [replacing, setReplacing] = useState(false)
  if (saved && !replacing)
    return (
      <View style={{ gap: space[2] }}>
        <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text style={[type.body, { fontFamily: 'Menlo', letterSpacing: px(2), color: colors.muted }]}>••••••••••••</Text>
          <Check size={px(16)} color={colors.success} />
          <Text accessibilityLabel={`Saved: ${label}`} style={[type.bodySm, { color: colors.success }]}>
            Saved
          </Text>
          <Button ghost small label="Replace" accessibilityLabel={`Replace the ${label}`} onPress={() => setReplacing(true)} />
        </View>
      </View>
    )
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
      <Field label={label} value={value} placeholder={placeholder} onChangeText={onChange} secureTextEntry textContentType="password" />
      {saved && (
        <Button
          ghost
          small
          label="Cancel"
          onPress={() => {
            onChange('')
            setReplacing(false)
          }}
        />
      )}
    </View>
  )
}

/** A channel's name and the fields of its kind; expert ones behind Advanced (web ChannelDialog `Fields`). */
function Fields({ kind, form, setForm, saved }: { kind: ChannelKind; form: ChannelForm; setForm: (form: ChannelForm) => void; saved: boolean }) {
  const { user } = useSession()
  const fields = channelKind(kind)?.fields.filter((f) => user?.advanced || !f.advanced) ?? []
  return (
    <>
      <Field label="Name (optional)" value={form.name ?? ''} maxLength={60} onChangeText={(name) => setForm({ ...form, name })} placeholder={channelKind(kind)?.label} autoCapitalize="words" />
      {fields.map((field) =>
        field.secret ? (
          <SecretField key={field.name} label={`${field.label}${field.optional ? ' (optional)' : ''}`} value={form.secret ?? ''} placeholder={field.placeholder} saved={saved} onChange={(secret) => setForm({ ...form, secret })} />
        ) : (
          <Field
            key={field.name}
            label={`${field.label}${field.optional ? ' (optional)' : ''}`}
            value={form[field.name] ?? ''}
            placeholder={field.placeholder}
            onChangeText={(text) => setForm({ ...form, [field.name]: text })}
            keyboardType={field.name === 'phone' ? 'phone-pad' : field.name === 'address' ? 'email-address' : 'default'}
          />
        ),
      )}
    </>
  )
}

/** Whether every field the kind needs is filled (the web's `required`). */
const complete = (kind: ChannelKind, form: ChannelForm, saved: boolean) =>
  (channelKind(kind)?.fields ?? []).every((f) => f.optional || f.advanced || (f.secret ? saved || !!form.secret?.trim() : !!form[f.name]?.trim()))

/**
 * Picks a kind of channel, then asks for its fields (web ChannelDialog `AddChannel`); `onAdd` saves it
 * (and throws to say why not). `unready`: kinds that can't be chosen yet, and why.
 */
export function AddChannel({ open, kinds, unready, onClose, onAdd }: { open: boolean; kinds: Kind[]; unready: Partial<Record<ChannelKind, string>>; onClose: () => void; onAdd: (kind: ChannelKind, form: ChannelForm) => Promise<void> }) {
  const [kind, setKind] = useState<ChannelKind | null>(null)
  const [form, setForm] = useState<ChannelForm>({})
  const [busy, setBusy] = useState(false)
  const chosen = kind ? channelKind(kind) : null
  const close = () => {
    setKind(null)
    setForm({})
    onClose()
  }
  async function add() {
    if (!chosen) return
    setBusy(true)
    try {
      await onAdd(chosen.kind, form)
      setKind(null)
      setForm({})
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onClose={close} title={chosen ? chosen.label : 'Add a channel'} description={chosen ? chosen.how : 'Where should notifications go?'}>
      {!chosen ? (
        <View style={{ gap: space[1] }}>
          {kinds.map((k, n) => {
            const Icon = ICONS[k.kind] ?? Bell
            const off = unready[k.kind]
            return (
              <Focusable key={k.kind} accessibilityRole="button" accessibilityLabel={k.label} accessibilityHint={off} disabled={!!off} hasTVPreferredFocus={n === 0} radius={radius.lg} onPress={() => setKind(k.kind)} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[3], opacity: off ? 0.5 : 1 }}>
                <Icon size={px(20)} color={colors.muted} />
                <View>
                  <Text style={[type.body, { color: colors.foreground }]}>{k.label}</Text>
                  {off ? <Muted>{off}</Muted> : null}
                </View>
              </Focusable>
            )
          })}
        </View>
      ) : (
        <View style={{ gap: space[4] }}>
          <Fields kind={chosen.kind} form={form} setForm={setForm} saved={false} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3] }}>
            <Button ghost label="Back" onPress={() => setKind(null)} />
            <Button primary label="Add" disabled={busy || !complete(chosen.kind, form, false)} onPress={() => void add()} />
          </View>
        </View>
      )}
    </Dialog>
  )
}

/** One of the person's channels (web notifications `ChannelCard`): its status, Settings, Test and switch; opened, its choices. */
export function ChannelCard({ channel, kinds, newTitles, onChange }: { channel: Channel; kinds: Schemas['NotificationKind'][]; newTitles: NewTitles; onChange: () => Promise<void> }) {
  const { api } = useSession()
  const theme = useTheme()
  const Icon = ICONS[channel.kind] ?? Bell
  const [testing, setTesting] = useState(false)
  const [open, setOpen] = useState(false)
  const path = { params: { path: { id: channel.id } } }

  async function patch(body: Schemas['ChannelChange']) {
    try {
      await unwrap(api.PATCH('/api/v1/me/channels/{id}', { ...path, body }))
      await onChange()
    } catch (e) {
      notice.set((e as Error).message)
    }
  }
  async function test() {
    setTesting(true)
    try {
      const result = await unwrap(api.POST('/api/v1/me/channels/{id}/test', path))
      notice.set(result.ok ? `Sent to ${channel.name}` : `${channel.name} didn’t get it${result.error ? `: ${result.error}` : ''}`)
      await onChange()
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setTesting(false)
    }
  }
  async function remove() {
    try {
      await unwrap(api.DELETE('/api/v1/me/channels/{id}', path))
      await onChange()
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  const custom = kinds.filter((k) => overrideOf(channel.overrides, k.key) !== 'same').length + (['libraries', 'skip_genres', 'announce'] as const).filter((k) => channel.filters?.[k] != null).length
  return (
    <View style={{ gap: space[3], borderRadius: radius.lg, backgroundColor: theme.background, paddingHorizontal: space[5], paddingVertical: space[4] }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[4] }}>
        <Icon size={px(20)} color={colors.muted} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
            {channel.name} {channel.this_device && <Text style={{ color: colors.muted }}>(this device)</Text>}
          </Text>
          <Muted>
            {channelKind(channel.kind)?.label}
            {custom > 0 ? ` · ${custom} chosen here` : ''}
            {channel.last_ok_at ? ` · last sent ${timeAgo(channel.last_ok_at)}` : ''}
          </Muted>
        </View>
        <Focusable accessibilityRole="button" accessibilityLabel="Settings" accessibilityState={{ expanded: open }} radius={radius.md} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: space[1.5], height: px(36), paddingHorizontal: space[3], borderRadius: radius.md, backgroundColor: theme.surfaceRaised }}>
          <Settings2 size={px(16)} color={colors.foreground} />
          <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>Settings</Text>
          <ChevronDown size={px(16)} color={colors.foreground} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
        </Focusable>
        <Button small label="Test" disabled={testing || !channel.enabled} onPress={() => void test()} />
        <Focusable accessibilityRole="switch" accessibilityLabel={`Send to ${channel.name}`} accessibilityState={{ checked: channel.enabled }} radius={radius.full} onPress={() => void patch({ enabled: !channel.enabled })}>
          <Switch on={channel.enabled} />
        </Focusable>
      </View>
      {channel.last_error ? <Text style={[type.bodySm, { color: colors.danger }]}>Last try failed: {channel.last_error}</Text> : null}
      {open && (
        <View style={{ gap: space[3], borderTopWidth: 1, borderTopColor: theme.border, paddingTop: space[4] }}>
          {kinds.map((kind) => (
            <View key={kind.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[6] }}>
              <Text style={[type.bodySm, { color: colors.foreground }]}>{notificationLabel(kind.key)}</Text>
              <Select label={`${notificationLabel(kind.key)} on ${channel.name}`} value={overrideOf(channel.overrides, kind.key)} options={OVERRIDES} onChange={(choice) => void patch({ overrides: withOverride(channel.overrides, kind.key, choice) })} minWidth={px(176)} />
            </View>
          ))}
          <View style={{ marginTop: space[3], gap: space[4], borderTopWidth: 1, borderTopColor: theme.border, paddingTop: space[4] }}>
            <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>New titles</Text>
            <NewTitleFilters filters={channel.filters ?? {}} inherit={newTitles.person} libraries={newTitles.libraries} genres={newTitles.genres} name={channel.name} onChange={(filters) => void patch({ filters })} />
          </View>
          <EditChannel channel={channel} onSave={patch} />
          <ToneButton tone="danger" label={`Remove ${channel.name}`} onPress={() => void remove()} />
        </View>
      )}
    </View>
  )
}

/** A channel's name and fields, to change (a blank secret keeps the saved one). */
function EditChannel({ channel, onSave }: { channel: Channel; onSave: (body: Schemas['ChannelChange']) => Promise<void> }) {
  const theme = useTheme()
  const initial = (): ChannelForm => ({ name: channel.name, ...Object.fromEntries(Object.entries(channel.config).filter(([, v]) => v != null)), secret: '' })
  const [form, setForm] = useState<ChannelForm>(initial)
  const kind = channelKind(channel.kind)
  if (!kind || kind.kind === 'device') return null
  return (
    <View style={{ marginTop: space[4], gap: space[3], alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: theme.border, paddingTop: space[4] }}>
      <Fields kind={kind.kind} form={form} setForm={setForm} saved={channel.secret_set} />
      <Button
        small
        label="Save"
        disabled={!complete(kind.kind, form, channel.secret_set)}
        onPress={() =>
          void onSave(channelChange(channel.kind, form)).then(() => setForm(initial()))
        }
      />
    </View>
  )
}
