import type { Schemas } from '@lithium/api-client'
import { languageName, PREFERRED_LANGUAGES, plural, unwrap } from '@lithium/core'
import { ListChecks, Pencil, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import Choice from '@/components/Choice'

type Profile = Schemas['QualityProfile']
type Form = {
  name: string
  qualities: string[]
  cutoff: string
  languages: string[]
  min_mb_per_hour: number | null
  max_mb_per_hour: number | null
  min_seeders: number
  preferred: string
  rejected: string
}

const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code }))
const toggled = (list: string[], value: string, on: boolean) => (on ? [...list, value] : list.filter((v) => v !== value))
const numberOrNull = (v: string) => (v === '' ? null : Number(v))

/** A group of a profile's rules, under its heading. */
function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 border-t pt-5">
      <h4 id={id} className="font-semibold">
        {title}
      </h4>
      {children}
    </section>
  )
}

export default function Page() {
  useTitle('Release rules · Lithium')
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [ladder, setLadder] = useState<Schemas['QualityLevel'][]>([])
  const [editing, setEditing] = useState<Profile | 'new' | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<Form>({
    name: '',
    qualities: [],
    cutoff: '',
    languages: [],
    min_mb_per_hour: null,
    max_mb_per_hour: null,
    min_seeders: 1,
    preferred: '',
    rejected: '',
  })
  const label = (id: string) => ladder.find((q) => q.id === id)?.label ?? id
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }))

  async function load() {
    const [p, l] = await Promise.all([unwrap(api().GET('/api/v1/quality-profiles')), unwrap(api().GET('/api/v1/qualities'))])
    setProfiles(p)
    setLadder(l)
  }
  useEffect(() => {
    void load()
  }, [])

  function edit(profile: Profile | 'new') {
    const p = profile === 'new' ? null : profile
    setForm({
      name: p?.name ?? '',
      qualities: [...(p?.qualities ?? ['webdl-1080p', 'bluray-1080p'])],
      cutoff: p?.cutoff ?? 'bluray-1080p',
      languages: [...(p?.languages ?? [])],
      min_mb_per_hour: p?.min_mb_per_hour ?? null,
      max_mb_per_hour: p?.max_mb_per_hour ?? null,
      min_seeders: p?.min_seeders ?? 1,
      preferred: (p?.preferred ?? []).map((t) => `${t.term} = ${t.score}`).join('\n'),
      rejected: (p?.rejected ?? []).join(', '),
    })
    setError('')
    setEditing(profile)
  }

  /** Changes the allowed qualities; the cutoff follows when it is no longer allowed. */
  function setQualities(allowed: string[]) {
    setForm((f) => ({ ...f, qualities: allowed, cutoff: allowed.length && !allowed.includes(f.cutoff) ? allowed.at(-1)! : f.cutoff }))
  }

  async function save() {
    setError('')
    const body = {
      ...form,
      preferred: form.preferred
        .split('\n')
        .map((line) => line.split('='))
        .filter(([term]) => term?.trim())
        .map(([term, score]) => ({ term: term!.trim(), score: Number(score ?? 10) || 10 })),
      rejected: form.rejected
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    }
    try {
      if (editing === 'new') await unwrap(api().POST('/api/v1/quality-profiles', { body }))
      else if (editing) await unwrap(api().PUT('/api/v1/quality-profiles/{id}', { params: { path: { id: editing.id } }, body }))
      setEditing(null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function remove(profile: Profile) {
    try {
      await unwrap(api().DELETE('/api/v1/quality-profiles/{id}', { params: { path: { id: profile.id } } }))
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const allowedInOrder = ladder.filter((q) => form.qualities.includes(q.id))

  return (
    <ServerSettingsLayout title="Release rules" description="Each library follows one set of rules for what Lithium grabs: which qualities and audio languages, how big, and when a file is good enough to stop upgrading." cards>
      <CardGrid>
      <SettingsSection icon={ListChecks} title="Profiles" status={`${profiles.length} ${profiles.length === 1 ? 'profile' : 'profiles'}`} defaultOpen>
      <ul className="flex flex-col gap-2">
        {profiles.map((profile) => (
          <li key={profile.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{profile.name}</p>
              <p className="text-sm text-muted-foreground">
                {profile.qualities.map(label).join(', ')} · stops at {label(profile.cutoff)}
                {profile.languages.length > 0 && <> · {profile.languages.map((l) => languageName(l)).join(', ')}</>}
              </p>
              {profile.used_by ? <p className="text-sm text-muted-foreground">Used by {plural(profile.used_by, 'library', 'libraries')}</p> : null}
            </div>
            <Button variant="secondary" size="sm" onClick={() => edit(profile)}>
              Edit
            </Button>
            {!profile.used_by && (
              <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void remove(profile)}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!editing && (
        <Button variant="secondary" className="self-start" onClick={() => edit('new')}>
          <Plus /> New profile
        </Button>
      )}
      </SettingsSection>

      {editing && (
        <SettingsSection key={editing === 'new' ? 'new' : editing.id} icon={Pencil} title={editing === 'new' ? 'New profile' : `Edit ${editing.name}`} status="Qualities, languages, sizes" defaultOpen>
        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input id="profile-name" value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={60} className="h-11" />
          </div>
          <Section id="rules-quality" title="Quality">
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-2 text-sm font-medium">
              Allowed qualities <span className="font-normal text-muted-foreground">(lowest first)</span>
            </legend>
            {[false, true].map((audio) => (
              <div key={String(audio)} className="flex flex-col gap-1">
                <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{audio ? 'Music' : 'Video'}</p>
                {ladder
                  .filter((q) => q.audio === audio)
                  .map((q) => (
                    <label key={q.id} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-1.5">
                      <input
                        type="checkbox"
                        value={q.id}
                        checked={form.qualities.includes(q.id)}
                        onChange={(e) => setQualities(toggled(form.qualities, q.id, e.target.checked))}
                        className="size-4 accent-[var(--primary)]"
                      />
                      {q.label}
                    </label>
                  ))}
              </div>
            ))}
          </fieldset>
          </Section>
          <Section id="rules-upgrades" title="Upgrades">
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-cutoff">Stop upgrading at</Label>
            <Choice id="profile-cutoff" value={form.cutoff} onChange={(cutoff) => set({ cutoff })} options={allowedInOrder.map((q) => ({ value: q.id, label: q.label }))} />
          </div>
          </Section>
          <Section id="rules-languages" title="Languages">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              Audio languages <span className="font-normal text-muted-foreground">(none checked accepts any; MULTi releases always count)</span>
            </legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {languageChoices.map((l) => (
                <label key={l.code} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    value={l.code}
                    checked={form.languages.includes(l.code)}
                    onChange={(e) => set({ languages: toggled(form.languages, l.code, e.target.checked) })}
                    className="size-4 accent-[var(--primary)]"
                  />
                  {l.name}
                </label>
              ))}
            </div>
          </fieldset>
          </Section>
          <Section id="rules-size" title="Size and seeders">
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-min">Smallest (MB per hour)</Label>
              <Input
                id="profile-min"
                value={form.min_mb_per_hour ?? ''}
                type="number"
                min="0"
                className="h-11 w-44"
                onChange={(e) => set({ min_mb_per_hour: numberOrNull(e.target.value) })}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-max">Largest (MB per hour)</Label>
              <Input
                id="profile-max"
                value={form.max_mb_per_hour ?? ''}
                type="number"
                min="0"
                className="h-11 w-44"
                onChange={(e) => set({ max_mb_per_hour: numberOrNull(e.target.value) })}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-seeders">Fewest seeders</Label>
              <Input id="profile-seeders" value={form.min_seeders} onChange={(e) => set({ min_seeders: Number(e.target.value) })} type="number" min="0" className="h-11 w-32" />
            </div>
          </div>
          </Section>
          <Section id="rules-words" title="Words">
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-preferred">
              Preferred words <span className="font-normal text-muted-foreground">(one per line, “word = points”)</span>
            </Label>
            <Textarea
              id="profile-preferred"
              value={form.preferred}
              onChange={(e) => set({ preferred: e.target.value })}
              rows={3}
              placeholder={'Atmos = 30\nHDR10+ = 20'}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-rejected">
              Rejected words <span className="font-normal text-muted-foreground">(comma separated)</span>
            </Label>
            <Input id="profile-rejected" value={form.rejected} onChange={(e) => set({ rejected: e.target.value })} placeholder="HC, Hardcoded" className="h-11" />
          </div>
          </Section>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit">Save profile</Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
        </SettingsSection>
      )}
      </CardGrid>
    </ServerSettingsLayout>
  )
}
