import type { Schemas } from '@lithium/api-client'
import { KIND_LABELS, SMART_SORTS, unwrap } from '@lithium/core'
import { Check, Share2, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { useLibraries } from '@/lib/libraries'
import { detailsChange, KINDS, numberOrNull, ROLE_OPTIONS, type SmartRules, toggleKind } from '@/lib/playlistForm'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { Focusable } from './Focusable'
import { Avatar } from './Sidebar'
import { Alert } from './settings/Settings'
import { Button, Dialog, Field, Select } from './ui'

type Playlist = Schemas['Playlist']

/** A checkbox row (the web's `size-4 accent-[var(--primary)]` box and its label); the whole row is selectable. */
export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const theme = useTheme()
  return (
    <Focusable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={() => onChange(!checked)} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[1] }}>
      <View style={{ width: px(16), height: px(16), alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: checked ? theme.accent : theme.border, backgroundColor: checked ? theme.accent : undefined }}>
        {checked && <Check size={px(12)} color={theme.accentForeground} />}
      </View>
      <Text style={[type.bodySm, { color: colors.foreground }]}>{label}</Text>
    </Focusable>
  )
}

/** The kinds a playlist takes (web components/playlists/KindPicker.tsx); `null` (all checked) takes anything. */
export function KindPicker({ value, onChange }: { value: string[] | null; onChange: (kinds: string[] | null) => void }) {
  const checked = value ?? KINDS
  return (
    <View accessibilityLabel="What it takes" style={{ gap: space[2] }}>
      <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>What it takes</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[6], rowGap: space[2] }}>
        {KINDS.map((kind) => (
          <Checkbox key={kind} label={KIND_LABELS[kind]!} checked={checked.includes(kind)} onChange={() => onChange(toggleKind(checked, kind))} />
        ))}
      </View>
    </View>
  )
}

/** A number field that's empty for "no limit" (web RuleEditor `NumberField`). */
function NumberField({ label, value, onChange }: { label: string; value: number | null | undefined; onChange: (value: number | null) => void }) {
  return <Field label={label} keyboardType="number-pad" value={value == null ? '' : String(value)} onChangeText={(text) => onChange(numberOrNull(text))} />
}

/**
 * What fills a smart playlist, with a live answer: how many titles match and the first ones (web
 * components/playlists/RuleEditor.tsx). Every field is optional but the kinds.
 */
export function RuleEditor({ value, onChange }: { value: SmartRules; onChange: (rules: SmartRules) => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const libraries = useLibraries()
  const [genres, setGenres] = useState<string[]>([])
  const [preview, setPreview] = useState<Schemas['SmartPreview'] | null>(null)
  const [error, setError] = useState('')
  const set = (patch: Partial<SmartRules>) => onChange({ ...value, ...patch })

  useEffect(() => {
    let live = true
    void Promise.all(libraries.map((l) => unwrap(api.GET('/api/v1/libraries/{id}/genres', { params: { path: { id: l.id } } })).catch(() => []))).then(
      (lists) => live && setGenres([...new Set(lists.flat().map((g) => g.label))].sort()),
    )
    return () => void (live = false)
  }, [api, libraries.length])
  // The answer follows the rules, a moment after the last change.
  const key = JSON.stringify(value)
  useEffect(() => {
    const timer = setTimeout(() => {
      unwrap(api.POST('/api/v1/playlists/smart/preview', { body: value })).then(
        (found) => (setPreview(found), setError('')),
        (e: Error) => (setPreview(null), setError(e.message)),
      )
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the rules
  }, [api, key])

  return (
    <View style={{ gap: space[5] }}>
      <KindPicker value={value.kinds.length === KINDS.length ? null : value.kinds} onChange={(kinds) => set({ kinds: kinds ?? KINDS })} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
        <Select label="Library" minWidth={px(176)} value={String(value.libraries?.[0] ?? '')} onChange={(v) => set({ libraries: v ? [Number(v)] : [] })} options={[{ value: '', label: 'Every library' }, ...libraries.map((l) => ({ value: String(l.id), label: l.name }))]} />
        <Select label="Genre" minWidth={px(176)} value={value.genres?.[0] ?? ''} onChange={(v) => set({ genres: v ? [v] : [] })} options={[{ value: '', label: 'Any genre' }, ...genres.map((g) => ({ value: g, label: g }))]} />
        <Select label="Order" minWidth={px(176)} value={value.sort ?? 'added'} onChange={(sort) => set({ sort })} options={SMART_SORTS} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
        <NumberField label="From year" value={value.year_from} onChange={(year_from) => set({ year_from })} />
        <NumberField label="To year" value={value.year_to} onChange={(year_to) => set({ year_to })} />
        <NumberField label="Added in the last … days" value={value.added_within_days} onChange={(added_within_days) => set({ added_within_days })} />
        <NumberField label="Rated at least (of 10)" value={value.min_rating} onChange={(min_rating) => set({ min_rating })} />
        <NumberField label="At most … minutes" value={value.max_length_minutes} onChange={(max_length_minutes) => set({ max_length_minutes })} />
        <NumberField label="At most … titles" value={value.limit} onChange={(limit) => set({ limit: limit ?? 100 })} />
      </View>
      <Checkbox label="Only what I haven’t watched or played" checked={!!value.unwatched} onChange={(unwatched) => set({ unwatched })} />
      <View accessibilityLiveRegion="polite" style={{ gap: space[3] }}>
        {error ? (
          <Alert>{error}</Alert>
        ) : (
          preview && (
            <>
              <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{preview.count === 1 ? '1 title matches' : `${preview.count} titles match`}</Text>
              <ScrollView horizontal accessibilityLabel="First titles" contentContainerStyle={{ gap: space[3] }}>
                {preview.items.map((item) => {
                  const poster = item.poster_url ?? (item.parent_id != null ? `/api/v1/items/${item.parent_id}/images/poster?v=0` : null)
                  return (
                    <View key={item.id} accessible accessibilityLabel={item.title} style={{ width: px(64), aspectRatio: 2 / 3, overflow: 'hidden', borderRadius: radius.md, backgroundColor: theme.surfaceRaised }}>
                      {poster ? <AuthImage path={poster} width={px(64)} style={{ width: '100%', height: '100%' }} /> : null}
                    </View>
                  )
                })}
              </ScrollView>
            </>
          )
        )}
      </View>
    </View>
  )
}

/** Who it's shared with and how far they may change it; add someone from this server (web ShareDialog). */
export function ShareDialog({ playlist, open, onClose, onChanged }: { playlist: Playlist; open: boolean; onClose: () => void; onChanged: () => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const path = { params: { path: { id: playlist.id } } }
  const [candidates, setCandidates] = useState<Schemas['ShareCandidate'][]>([])
  const [person, setPerson] = useState('')
  const [role, setRole] = useState('add')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    void unwrap(api.GET('/api/v1/playlists/{id}/candidates', path)).then(setCandidates, () => setCandidates([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per opening and member count
  }, [open, playlist.members.length])
  async function act(work: Promise<unknown>) {
    setError('')
    try {
      await work
      onChanged()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Share ${playlist.name}`} description="People on this server see it in their playlists. Each one gets what they may do." width={px(576)}>
      <View accessibilityLabel="Shared with" style={{ gap: space[2] }}>
        {playlist.members.map((m) => (
          <View key={m.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <Avatar name={m.name} seed={m.user_id} url={m.avatar_url} size={px(28)} />
            <Text numberOfLines={1} style={[type.body, { flex: 1, minWidth: 0, color: colors.foreground }]}>
              {m.name}
            </Text>
            {m.role === 'owner' ? (
              <Text style={[type.bodySm, { color: colors.muted }]}>Owner</Text>
            ) : (
              <>
                <Select label={`What ${m.name} may do`} minWidth={px(208)} value={m.role} options={ROLE_OPTIONS} onChange={(value) => void act(unwrap(api.PUT('/api/v1/playlists/{id}/members', { ...path, body: { user_id: m.user_id, role: value } })))} />
                <Button ghost accessibilityLabel={`Stop sharing with ${m.name}`} icon={<X size={px(16)} color={colors.foreground} />} onPress={() => void act(unwrap(api.DELETE('/api/v1/playlists/{id}/members/{user_id}', { params: { path: { id: playlist.id, user_id: m.user_id } } })))} />
              </>
            )}
          </View>
        ))}
      </View>
      <View style={{ height: 1, backgroundColor: theme.border }} />
      {candidates.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space[3] }}>
          <Select label="Person" placeholder="Someone" minWidth={px(160)} value={person} options={candidates.map((c) => ({ value: String(c.user_id), label: c.name }))} onChange={setPerson} />
          <Select label="What they may do" minWidth={px(208)} value={role} options={ROLE_OPTIONS} onChange={setRole} />
          <Button
            large
            primary
            label="Share"
            icon={<Share2 size={px(16)} color={theme.accentForeground} />}
            disabled={!person}
            onPress={() => void act(unwrap(api.PUT('/api/v1/playlists/{id}/members', { ...path, body: { user_id: Number(person), role } }))).then((ok) => ok && setPerson(''))}
          />
        </View>
      ) : (
        <Text style={[type.bodySm, { color: colors.muted }]}>Everyone on this server already has it.</Text>
      )}
      <Alert>{error}</Alert>
    </Dialog>
  )
}

/** Name and description (manage); what it takes is the owner's (web EditDialog). */
export function EditDialog({ playlist, open, onClose, onSaved }: { playlist: Playlist; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { api } = useSession()
  const [name, setName] = useState(playlist.name)
  const [description, setDescription] = useState(playlist.description ?? '')
  const [kinds, setKinds] = useState<string[] | null>(playlist.allowed_kinds ?? null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setName(playlist.name)
    setDescription(playlist.description ?? '')
    setKinds(playlist.allowed_kinds ?? null)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fresh per opening
  }, [open])
  async function save() {
    setError('')
    try {
      await unwrap(api.PATCH('/api/v1/playlists/{id}', { params: { path: { id: playlist.id } }, body: detailsChange(playlist, name.trim(), description, kinds) }))
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Edit details" width={px(576)}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={100} autoCapitalize="sentences" hasTVPreferredFocus />
      <Field label="Description" value={description} onChangeText={setDescription} placeholder="What it’s for (optional)" maxLength={1000} multiline autoCapitalize="sentences" />
      {playlist.role === 'owner' && playlist.kind !== 'smart' && <KindPicker value={kinds} onChange={setKinds} />}
      <Alert>{error}</Alert>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <Button large primary label="Save" disabled={!name.trim()} onPress={() => void save()} />
        <Button large ghost label="Cancel" onPress={onClose} />
      </View>
    </Dialog>
  )
}

/** A smart playlist's rules, edited with their live answer (web RulesDialog). */
export function RulesDialog({ playlist, open, onClose, onSaved }: { playlist: Playlist; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { api } = useSession()
  const [value, setValue] = useState<SmartRules | null>(playlist.rules ?? null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setValue(playlist.rules ?? null)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fresh per opening
  }, [open])
  async function save() {
    if (!value) return
    setError('')
    try {
      await unwrap(api.PATCH('/api/v1/playlists/{id}', { params: { path: { id: playlist.id } }, body: { rules: value } }))
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Its rules" description="What fills this playlist, for everyone it’s shared with, as each of them may see it." width={px(672)}>
      {value && <RuleEditor value={value} onChange={setValue} />}
      <Alert>{error}</Alert>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <Button large primary label="Save" onPress={() => void save()} />
        <Button large ghost label="Cancel" onPress={onClose} />
      </View>
    </Dialog>
  )
}
