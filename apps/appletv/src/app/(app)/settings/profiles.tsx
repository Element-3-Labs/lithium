import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { Plus, Trash2 } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Alert, Labelled, ListRow, Muted, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { Avatar } from '@/components/Sidebar'
import { Button, Dialog, Field, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

type Profile = Schemas['Profile']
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

function Family() {
  const { api, serverName } = useSession()
  const [members, setMembers] = useState<Profile[] | null>(null)
  const [editing, setEditing] = useState<Profile | null>(null)
  const [libraries, setLibraries] = useState<Schemas['Library'][]>([])
  const reload = useCallback(() => void unwrap(api.GET('/api/v1/me/profiles')).then((list) => setMembers([...list].sort((a, b) => Number(b.holder) - Number(a.holder))), (e: Error) => notice.set(e.message)), [api])
  useEffect(reload, [reload])
  useEffect(() => void unwrap(api.GET('/api/v1/libraries')).then(setLibraries, () => {}), [api])

  if (editing)
    return (
      <Editor
        member={editing}
        libraries={libraries}
        serverName={serverName}
        isNew={!members?.some((m) => m.uid === editing.uid)}
        onDone={() => {
          setEditing(null)
          reload()
        }}
      />
    )
  if (!members) return <Muted>Loading…</Muted>
  // Every library the holder has, until the holder narrows it.
  const blank = (): Profile => ({ id: 0, uid: newUid(), display_name: '', avatar_url: null, has_pin: false, max_age: null, library_ids: libraries.map((l) => l.id), requests: true, holder: false })
  return (
    <View style={{ gap: space[6] }}>
      <View style={{ gap: space[2] }}>
        {members.map((member, n) => (
          <ListRow key={member.uid}>
            <Avatar name={member.display_name} seed={member.uid} url={member.avatar_url} size={px(44)} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{member.display_name}</Text>
              <Muted>
                {[member.holder ? 'You: you sign in' : null, member.has_pin ? 'PIN' : null, member.max_age !== null ? `Up to ${member.max_age}` : null, member.holder ? null : member.library_ids.length === 1 ? '1 library' : `${member.library_ids.length} libraries`].filter(Boolean).join(' · ')}
              </Muted>
            </View>
            {member.holder ? (
              <Button ghost small autoFocus={n === 0} label={member.has_pin ? 'Change your PIN' : 'Add a PIN'} onPress={() => router.replace('/settings?pin')} />
            ) : (
              <Button small autoFocus={n === 0} label="Edit" onPress={() => setEditing(member)} />
            )}
          </ListRow>
        ))}
      </View>
      <Button label="Add a profile" icon={<Plus size={px(16)} color={colors.foreground} />} onPress={() => setEditing(blank())} />
      <Muted>Profiles follow you to every server you use. To add one, sign in to it in Servers.</Muted>
    </View>
  )
}

function Editor({ member, libraries, serverName, isNew, onDone }: { member: Profile; libraries: Schemas['Library'][]; serverName: string | null; isNew: boolean; onDone: () => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const [name, setName] = useState(member.display_name)
  const [maxAge, setMaxAge] = useState(member.max_age ?? null)
  const [requests, setRequests] = useState(member.requests)
  const [chosen, setChosen] = useState(member.library_ids)
  const [pin, setPin] = useState<string | undefined>(undefined)
  const [password, setPassword] = useState('')
  // Removing deletes their history everywhere: that alone asks for the holder's password.
  const [removing, setRemoving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pinOk = pin === undefined || pin === '' || /^\d{4,8}$/.test(pin)

  async function save() {
    setBusy(true)
    setError('')
    try {
      await unwrap(api.PUT('/api/v1/me/profiles/{uid}', { params: { path: { uid: member.uid } }, body: { display_name: name.trim(), max_age: maxAge, requests, library_ids: chosen, ...(pin !== undefined && { pin }) } }))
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
      await unwrap(api.DELETE('/api/v1/me/profiles/{uid}', { params: { path: { uid: member.uid } }, body: { password } }))
      onDone()
    } catch (e) {
      setError((e as ApiError).status === 403 ? `That isn’t your password on ${serverName || 'this server'}.` : (e as Error).message)
      setBusy(false)
    }
  }
  const toggle = (id: number, on: boolean) => setChosen(on ? [...chosen, id] : chosen.filter((l) => l !== id))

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
      <View style={{ maxWidth: px(448) }}>
        <SwitchRow small title="Can ask for titles, as you can" on={requests} onChange={setRequests} />
      </View>
      <View style={{ gap: space[2] }} accessibilityLabel="Libraries">
        <Text style={[type.bodySm, { marginBottom: space[2], fontWeight: '500', color: colors.foreground }]}>Libraries</Text>
        <View style={{ borderRadius: radius.lg, backgroundColor: theme.background, paddingHorizontal: space[5], paddingVertical: space[4], gap: space[3] }}>
          <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{serverName || 'Server'}</Text>
          {libraries.map((library) => (
            <SwitchRow key={library.id} small title={library.name} on={chosen.includes(library.id)} onChange={(on) => toggle(library.id, on)} />
          ))}
          {!libraries.length && <Muted>No libraries you can give here.</Muted>}
        </View>
      </View>
      {removing && <Field label={`Your password, to remove ${member.display_name}`} value={password} onChangeText={setPassword} secureTextEntry textContentType="password" hasTVPreferredFocus />}
      <Alert>{error}</Alert>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button primary label={busy ? 'Saving…' : isNew ? 'Add' : 'Save'} disabled={busy || !name.trim() || !pinOk} onPress={() => void save()} />
        <Button ghost label="Cancel" onPress={onDone} />
        {!isNew && <Button ghost label={`Remove ${member.display_name}`} icon={<Trash2 size={px(16)} color={colors.foreground} />} disabled={busy} onPress={() => (password ? setConfirming(true) : setRemoving(true))} />}
      </View>
      <Dialog open={confirming} onClose={() => setConfirming(false)} title={`Remove ${member.display_name}?`} description="Their history, playlists and settings are deleted on every server.">
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
          <Button label="Cancel" autoFocus onPress={() => setConfirming(false)} />
          <Button primary label="Remove" onPress={() => void remove()} />
        </View>
      </Dialog>
    </View>
  )
}
