import type { Schemas } from '@lithium/api-client'
import { describeWindow, limitsBody, limitsDraft, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { Plus, Trash2 } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import ParentalLimits from '@/components/settings/ParentalLimits'
import { Alert, Labelled, ListRow, Muted, SettingsLayout, SwitchRow, ToneButton } from '@/components/settings/Settings'
import { Avatar } from '@/components/Sidebar'
import { SaveButton } from '@/components/SaveButton'
import { Button, Dialog, Field, Select, TextButton } from '@/components/ui'
import { useSaving } from '@/lib/useSaving'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { family, libraryCount, type Member, type Profile, removeProfile, saveProfile, type Servers } from '@/lib/profiles'
import { useServers, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

const AGES = [0, 6, 10, 12, 14, 16, 18]

/** web pages/settings/profiles.tsx: the account holder's family, each with their own history, libraries and age limit. */
export default function Screen() {
  const { user } = useSession()
  const holder = user?.kind === 'local' && user.profile_of == null
  return (
    <SettingsLayout
      title="Profiles"
      description="Your family on Lithium. Only you sign in to your servers; everyone else picks their profile on Who’s watching?, with their own history, settings, libraries and age limit."
    >
      {holder ? <Family /> : <Text style={[type.body, { color: colors.muted }]}>{user?.kind === 'remote' ? 'Profiles are for accounts of this server.' : 'Profiles are managed by the account holder: switch to them to make changes.'}</Text>}
    </SettingsLayout>
  )
}

/** A random v4 UUID for a new profile (its id on every server). Not a secret: opening it needs the holder's session. */
const newUid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => ((c === 'x' ? 0 : 8) + Math.floor(Math.random() * (c === 'x' ? 16 : 4))).toString(16))

/** The servers in use, as `lib/profiles.ts` reads them. */
function useFamilyServers(): Servers & { keys: string } {
  const { inUse, apiFor } = useServers()
  const keys = inUse.map((s) => `${s.key}:${s.token}`).join(' ')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` stands for the servers in use
  return useMemo(() => ({ list: inUse.map((s) => ({ key: s.key, name: s.name })), apiFor, keys }), [keys, apiFor])
}

function Family() {
  const servers = useFamilyServers()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [editing, setEditing] = useState<Member | null>(null)
  const [libraries, setLibraries] = useState<Record<string, Schemas['Library'][]>>({})
  const reload = useCallback(() => void family(servers).then(setMembers, (e: Error) => notice.set(e.message)), [servers])
  useEffect(reload, [reload])
  useEffect(() => {
    for (const s of servers.list) void unwrap(servers.apiFor(s.key).GET('/api/v1/libraries')).then((list) => setLibraries((all) => ({ ...all, [s.key]: list })), () => {})
  }, [servers])

  if (editing)
    return (
      <Editor
        member={editing}
        libraries={libraries}
        servers={servers}
        isNew={!members?.some((m) => m.uid === editing.uid)}
        onDone={() => {
          setEditing(null)
          reload()
        }}
      />
    )
  if (!members) return <Muted>Loading…</Muted>
  const blankOn = (key: string): Profile => ({ id: 0, uid: '', display_name: '', avatar_url: null, has_pin: false, max_age: null, library_ids: (libraries[key] ?? []).map((l) => l.id), requests: true, holder: false, blocked_tags: [] })
  // Every library the holder has, on every server, until the holder narrows it.
  const blank = (): Member => ({ ...blankOn(''), uid: newUid(), library_ids: [], on: Object.fromEntries(servers.list.map((s) => [s.key, blankOn(s.key)])) })
  return (
    <View style={{ gap: space[6] }}>
      <View style={{ gap: space[2] }}>
        {members.map((member, n) => {
          const count = libraryCount(member)
          return (
            <ListRow key={member.uid}>
              <Avatar name={member.display_name} seed={member.uid} url={member.avatar_url} size={px(44)} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{member.display_name}</Text>
                <Muted>{[member.holder ? 'You: you sign in' : null, member.has_pin ? 'PIN' : null, member.max_age !== null ? `Up to ${member.max_age}` : null, member.blocked_tags?.length || member.allowed_tags ? 'Tag limits' : null, member.schedule ? (member.schedule.length ? member.schedule.map(describeWindow).join(', ') : 'Never plays') : null, member.holder ? null : count === 1 ? '1 library' : `${count} libraries`].filter(Boolean).join(' · ')}</Muted>
              </View>
              {member.holder ? (
                <Button ghost small autoFocus={n === 0} label={member.has_pin ? 'Change your PIN' : 'Add a PIN'} onPress={() => router.push('/settings?pin')} />
              ) : (
                <Button small autoFocus={n === 0} label="Edit" onPress={() => setEditing(member)} />
              )}
            </ListRow>
          )
        })}
      </View>
      <Button label="Add a profile" icon={<Plus size={px(16)} color={colors.foreground} />} onPress={() => setEditing(blank())} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
        <Muted>Profiles follow you to every server you use. To add one, sign in to it in </Muted>
        <TextButton label="Servers" onPress={() => router.push('/settings/servers')} />
        <Muted>.</Muted>
      </View>
    </View>
  )
}

function Editor({ member, libraries, servers, isNew, onDone }: { member: Member; libraries: Record<string, Schemas['Library'][]>; servers: Servers; isNew: boolean; onDone: () => void }) {
  const theme = useTheme()
  const [name, setName] = useState(member.display_name)
  const [maxAge, setMaxAge] = useState(member.max_age ?? null)
  const [requests, setRequests] = useState(member.requests)
  const [limits, setLimits] = useState(() => limitsDraft(member))
  const [chosen, setChosen] = useState<Record<string, number[]>>(() => Object.fromEntries(Object.entries(member.on).map(([key, p]) => [key, p.library_ids])))
  const [pin, setPin] = useState<string | undefined>(undefined)
  const [password, setPassword] = useState('')
  // Removing deletes their history everywhere: that alone asks for the holder's password.
  const [removing, setRemoving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const saving = useSaving()
  const [error, setError] = useState('')
  const pinOk = pin === undefined || pin === '' || /^\d{4,8}$/.test(pin)

  async function save() {
    setBusy(true)
    setError('')
    try {
      await saving.track(saveProfile(servers, member.uid, { display_name: name.trim(), max_age: maxAge, requests, ...limitsBody(limits), ...(pin !== undefined && { pin }) }, chosen))
      notice.set(isNew ? `${name.trim()} can now pick their profile.` : 'Saved.')
      onDone()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  async function remove() {
    setConfirming(false)
    setBusy(true)
    try {
      await removeProfile(servers, member.uid, password)
      onDone()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const toggle = (server: string, id: number, on: boolean) => {
    const current = chosen[server] ?? []
    setChosen({ ...chosen, [server]: on ? [...current, id] : current.filter((l) => l !== id) })
  }

  return (
    <View style={{ gap: space[6] }}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={100} autoCapitalize="words" hasTVPreferredFocus />
      <View style={{ gap: space[2], alignItems: 'flex-start' }}>
        <Field label="PIN" value={pin ?? ''} placeholder={member.has_pin && pin === undefined ? 'Unchanged' : 'None'} onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" />
        <Muted>Optional: 4 to 8 digits, asked when someone picks this profile.</Muted>
        {member.has_pin && pin === undefined && <Button ghost small label="Remove the PIN" onPress={() => setPin('')} />}
      </View>
      <Labelled label="Age limit" hint="Never above yours.">
        <Select label="Age limit" value={maxAge === null ? 'none' : String(maxAge)} onChange={(v) => setMaxAge(v === 'none' ? null : Number(v))} options={[{ value: 'none', label: 'No age limit' }, ...AGES.map((age) => ({ value: String(age), label: `Up to ${age}` }))]} minWidth={px(224)} />
      </Labelled>
      <ParentalLimits value={limits} onChange={setLimits} />
      <View style={{ maxWidth: px(448) }}>
        <SwitchRow small title="Can ask for titles, as you can" on={requests} onChange={setRequests} />
      </View>
      <View style={{ gap: space[4] }} accessibilityLabel="Libraries">
        <Text style={[type.bodySm, { marginBottom: space[2], fontWeight: '500', color: colors.foreground }]}>Libraries</Text>
        {servers.list.map((server) => (
          <View key={server.key} style={{ borderRadius: radius.lg, backgroundColor: theme.background, paddingHorizontal: space[5], paddingVertical: space[4], gap: space[3] }}>
            <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{server.name || 'Server'}</Text>
            {(libraries[server.key] ?? []).map((library) => (
              <SwitchRow key={library.id} small title={library.name} on={(chosen[server.key] ?? []).includes(library.id)} onChange={(on) => toggle(server.key, library.id, on)} />
            ))}
            {!libraries[server.key]?.length && <Muted>No libraries you can give here.</Muted>}
          </View>
        ))}
      </View>
      {removing && <Field label={`Your password, to remove ${member.display_name}`} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" hasTVPreferredFocus />}
      <Alert>{error}</Alert>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <SaveButton state={saving.state} primary label={isNew ? 'Add' : 'Save'} disabled={busy || !name.trim() || !pinOk} onPress={() => void save()} />
        <Button ghost label="Cancel" onPress={onDone} />
        {!isNew && <Button ghost label={`Remove ${member.display_name}`} icon={<Trash2 size={px(16)} color={colors.foreground} />} disabled={busy} onPress={() => (password ? setConfirming(true) : setRemoving(true))} />}
      </View>
      <Dialog open={confirming} onClose={() => setConfirming(false)} title={`Remove ${member.display_name}?`} description="Their history, playlists and settings are deleted on every server.">
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
          <Button label="Cancel" autoFocus onPress={() => setConfirming(false)} />
          <ToneButton tone="destructive" label="Remove" onPress={() => void remove()} />
        </View>
      </Dialog>
    </View>
  )
}
