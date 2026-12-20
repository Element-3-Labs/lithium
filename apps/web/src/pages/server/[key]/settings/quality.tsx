import type { Schemas } from '@lithium/api-client'
import { languageName, plural, unwrap } from '@lithium/core'
import LanguageChecks from '@/components/LanguageChecks'
import { ListChecks, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import SaveButton from '@/components/SaveButton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useSaving } from '@/hooks/useSaving'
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
  /** Sizes in GB, as typed ('' for no limit). */
  sizes: Record<SizeKey, string>
  min_seeders: number
  min_confidence: number
  delay_hours: number
  max_age_days: number | null
  preferred: string
  rejected: string
  required: string
  groups_preferred: string
  groups_blocked: string
  codecs_blocked: string[]
  hdr_blocked: string[]
}

type SizeKey = 'movie_min_mb' | 'movie_max_mb' | 'episode_min_mb' | 'episode_max_mb' | 'album_min_mb' | 'album_max_mb'
const SIZES: { kind: string; min: SizeKey; max: SizeKey }[] = [
  { kind: 'movie', min: 'movie_min_mb', max: 'movie_max_mb' },
  { kind: 'episode', min: 'episode_min_mb', max: 'episode_max_mb' },
  { kind: 'album', min: 'album_min_mb', max: 'album_max_mb' },
]
const CODECS: [string, string][] = [
  ['h264', 'H.264'],
  ['hevc', 'HEVC'],
  ['av1', 'AV1'],
  ['vc1', 'VC-1'],
  ['mpeg2', 'MPEG-2'],
  ['xvid', 'Xvid'],
]
const HDR: [string, string][] = [
  ['dv-only', 'Dolby Vision without HDR10'],
  ['dv', 'Dolby Vision'],
  ['hdr10plus', 'HDR10+'],
  ['hlg', 'HLG'],
]

const toggled = (list: string[], value: string, on: boolean) => (on ? [...list, value] : list.filter((v) => v !== value))
const numberOrNull = (v: string) => (v === '' ? null : Number(v))
const words = (v: string) =>
  v
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
const gb = (mb: number | null | undefined) => (mb == null ? '' : String(Math.round((mb / 1024) * 10) / 10))
const mb = (gb: string) => (gb.trim() === '' ? null : Math.round(Number(gb) * 1024))

/** A group of a profile's rules, under its heading. */
function Section({ id, title, help, children }: { id: string; title: string; help: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} aria-describedby={`${id}-help`} className="flex flex-col gap-4 border-t pt-5">
      <div className="flex flex-col gap-1">
        <h4 id={id} className="font-semibold">
          {title}
        </h4>
        <p id={`${id}-help`} className="max-w-prose text-sm text-muted-foreground">
          {help}
        </p>
      </div>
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
  const saving = useSaving()
  const [form, setForm] = useState<Form>({
    name: '',
    qualities: [],
    cutoff: '',
    languages: [],
    sizes: { movie_min_mb: '', movie_max_mb: '', episode_min_mb: '', episode_max_mb: '', album_min_mb: '', album_max_mb: '' },
    min_seeders: 1,
    min_confidence: 70,
    delay_hours: 0,
    max_age_days: null,
    preferred: '',
    rejected: '',
    required: '',
    groups_preferred: '',
    groups_blocked: '',
    codecs_blocked: [],
    hdr_blocked: [],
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
      sizes: Object.fromEntries(SIZES.flatMap((s) => [s.min, s.max]).map((key) => [key, gb(p?.[key])])) as Form['sizes'],
      min_seeders: p?.min_seeders ?? 1,
      min_confidence: p?.min_confidence ?? 70,
      delay_hours: p?.delay_hours ?? 0,
      max_age_days: p?.max_age_days ?? null,
      preferred: (p?.preferred ?? []).map((t) => `${t.term} = ${t.score}`).join('\n'),
      rejected: (p?.rejected ?? []).join(', '),
      required: (p?.required ?? []).join(', '),
      groups_preferred: (p?.groups_preferred ?? []).join(', '),
      groups_blocked: (p?.groups_blocked ?? []).join(', '),
      codecs_blocked: [...(p?.codecs_blocked ?? [])],
      hdr_blocked: [...(p?.hdr_blocked ?? [])],
    })
    setError('')
    setEditing(profile)
  }

  /** Changes the allowed qualities; a cutoff no longer allowed becomes the best one left (of video, or of music). */
  function setQualities(allowed: string[]) {
    setForm((f) => {
      if (!allowed.length || allowed.includes(f.cutoff)) return { ...f, qualities: allowed }
      const left = ladder.filter((q) => allowed.includes(q.id))
      const audio = ladder.find((q) => q.id === f.cutoff)?.audio
      return { ...f, qualities: allowed, cutoff: (left.filter((q) => q.audio === audio).at(-1) ?? left.at(-1)!).id }
    })
  }

  async function save() {
    setError('')
    const { sizes, ...rest } = form
    const body = {
      ...rest,
      ...(Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, mb(value)])) as Record<SizeKey, number | null>),
      qualities: allowedInOrder.map((q) => q.id),
      preferred: form.preferred
        .split('\n')
        .map((line) => line.split('='))
        .filter(([term]) => term?.trim())
        .map(([term, score]) => ({ term: term!.trim(), score: Number(score ?? 10) || 10 })),
      rejected: words(form.rejected),
      required: words(form.required),
      groups_preferred: words(form.groups_preferred),
      groups_blocked: words(form.groups_blocked),
    }
    try {
      if (editing === 'new') await saving.track(unwrap(api().POST('/api/v1/quality-profiles', { body })))
      else if (editing) await saving.track(unwrap(api().PUT('/api/v1/quality-profiles/{id}', { params: { path: { id: editing.id } }, body })))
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
    <ServerSettingsLayout title="Release rules" description="Each library follows one set of rules for what Lithium grabs on its own: which qualities and audio languages, how big, how sure it must be of the title, and when a file is good enough to stop upgrading." cards>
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
      <Button variant="secondary" className="self-start" onClick={() => edit('new')}>
        <Plus /> New profile
      </Button>
      </SettingsSection>
      </CardGrid>

      <Dialog open={editing != null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{editing === 'new' ? 'New profile' : `Edit ${editing?.name ?? ''}`}</DialogTitle>
          <DialogDescription>Qualities, languages, sizes, confidence, words and timing.</DialogDescription>
        </DialogHeader>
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
          <Section id="rules-quality" title="Quality" help="Lithium only grabs releases in a quality checked here; anything else is skipped. A better quality always wins over a lower one, whatever the other rules add.">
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
          <Section id="rules-upgrades" title="Upgrades" help="Once you have a file, Lithium keeps looking for a better quality and replaces it. When the file reaches this quality, it stops looking (a fixed PROPER or REPACK of the same release still replaces it).">
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-cutoff">Stop upgrading at</Label>
            <Choice id="profile-cutoff" value={form.cutoff} onChange={(cutoff) => set({ cutoff })} options={allowedInOrder.map((q) => ({ value: q.id, label: q.label }))} />
          </div>
          </Section>
          <Section id="rules-languages" title="Languages" help="Only releases with one of these audio languages are grabbed, read from the release name (VFF, GERMAN, MULTi…). A release that names no language counts as English.">
          <LanguageChecks
            legend={<>Audio languages <span className="font-normal text-muted-foreground">(none checked accepts any; MULTi releases always count)</span></>}
            value={form.languages}
            onChange={(languages) => set({ languages })}
          />
          </Section>
          <Section id="rules-size" title="Size and seeders" help="Skips fakes, samples and oversized remuxes: a release outside these sizes is not grabbed. Seeders only apply to torrents: with fewer people sharing it, a download may never finish.">
          <p className="text-sm text-muted-foreground">In GB, each optional: leave a box empty for no limit. A season pack is judged per episode, so a 20 GB pack of 10 episodes counts as 2 GB.</p>
          <div className="grid w-fit grid-cols-1 gap-4 sm:grid-cols-2">
            {SIZES.map(({ kind, min, max }) =>
              [min, max].map((key) => (
                <div key={key} className="flex flex-col gap-2">
                  <Label htmlFor={`profile-${key}`}>
                    {key === min ? 'Smallest' : 'Largest'} {kind}
                  </Label>
                  <Input
                    id={`profile-${key}`}
                    value={form.sizes[key]}
                    type="number"
                    min="0"
                    step="0.1"
                    inputMode="decimal"
                    className="h-11 w-44"
                    onChange={(e) => set({ sizes: { ...form.sizes, [key]: e.target.value } })}
                  />
                </div>
              )),
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-seeders">Fewest seeders</Label>
              <Input id="profile-seeders" value={form.min_seeders} onChange={(e) => set({ min_seeders: Number(e.target.value) })} type="number" min="0" className="h-11 w-44" />
            </div>
          </div>
          </Section>
          <Section id="rules-match" title="Match" help="Release names are guesses: this decides how sure Lithium must be before it downloads on its own, without asking you.">
          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-confidence">Grab on its own from a confidence of</Label>
            <Input
              id="profile-confidence"
              value={form.min_confidence}
              onChange={(e) => set({ min_confidence: Number(e.target.value) })}
              type="number"
              min="0"
              max="100"
              className="h-11 w-32"
              aria-describedby="profile-confidence-help"
            />
            <p id="profile-confidence-help" className="max-w-prose text-sm text-muted-foreground">
              Confidence (0 to 100) is how sure Lithium is that a release is the title you want: its name and year, its size for the runtime, and its season and episode. Higher is safer but grabs less; lower grabs more, with more wrong files. You can still grab any release by hand.
            </p>
          </div>
          </Section>
          <Section id="rules-words" title="Words and groups" help="Words are matched whole, in any case, in the release name: “HC” matches “Movie.2024.HC.1080p” but not “Chase”. Rejected and blocked items skip a release; preferred ones only rank releases of the same quality, never a lower quality above a higher one.">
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
              aria-describedby="profile-preferred-help"
            />
            <p id="profile-preferred-help" className="max-w-prose text-sm text-muted-foreground">
              Each word found in a release name adds its points (10 when none are given); among releases of the same quality, the most points wins. A negative number makes a word less wanted without rejecting it.
            </p>
          </div>
          {(
            [
              ['rejected', 'Rejected words', 'HC, Hardcoded', '', 'A release with any of these words is never grabbed.'],
              ['required', 'Required words', 'MULTi, VOSTFR', 'at least one', 'A release must have one of these words to be grabbed. Leave empty to require nothing.'],
              ['groups_preferred', 'Preferred release groups', 'NTb, FLUX', '', 'The group is the name after the last dash (“…x264-NTb”). A release from these groups goes first among releases of the same quality.'],
              ['groups_blocked', 'Blocked release groups', 'YIFY', '', 'A release from these groups is never grabbed.'],
            ] as const
          ).map(([key, title, placeholder, note, help]) => (
            <div key={key} className="flex flex-col gap-2">
              <Label htmlFor={`profile-${key}`}>
                {title} <span className="font-normal text-muted-foreground">(comma separated{note ? `, ${note}` : ''})</span>
              </Label>
              <Input id={`profile-${key}`} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} placeholder={placeholder} className="h-11" aria-describedby={`profile-${key}-help`} />
              <p id={`profile-${key}-help`} className="max-w-prose text-sm text-muted-foreground">
                {help}
              </p>
            </div>
          ))}
          </Section>
          <Section id="rules-formats" title="Formats" help="Block what your screens can’t play well. A checked codec or HDR format is never grabbed. “Dolby Vision without HDR10” plays with wrong colours on a screen without Dolby Vision; releases with an HDR10 fallback stay allowed.">
          {(
            [
              ['codecs_blocked', 'Blocked codecs', CODECS],
              ['hdr_blocked', 'Blocked HDR', HDR],
            ] as const
          ).map(([key, legend, options]) => (
            <fieldset key={key} className="flex flex-col gap-1">
              <legend className="mb-2 text-sm font-medium">{legend}</legend>
              {options.map(([id, name]) => (
                <label key={id} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-1.5">
                  <input
                    type="checkbox"
                    checked={form[key].includes(id)}
                    onChange={(e) => set({ [key]: toggled(form[key], id, e.target.checked) })}
                    className="size-4 accent-[var(--primary)]"
                  />
                  {name}
                </label>
              ))}
            </fieldset>
          ))}
          </Section>
          <Section id="rules-timing" title="Timing" help="When Lithium grabs: right away, or after waiting a little for a better release.">
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-delay">Wait for a better release (hours)</Label>
              <Input
                id="profile-delay"
                value={form.delay_hours}
                onChange={(e) => set({ delay_hours: Number(e.target.value) })}
                type="number"
                min="0"
                max="720"
                className="h-11 w-44"
                aria-describedby="profile-delay-help"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="profile-age">Skip releases older than (days)</Label>
              <Input
                id="profile-age"
                value={form.max_age_days ?? ''}
                onChange={(e) => set({ max_age_days: numberOrNull(e.target.value) })}
                type="number"
                min="1"
                className="h-11 w-44"
              />
            </div>
          </div>
          <p id="profile-delay-help" className="max-w-prose text-sm text-muted-foreground">
            Once a fitting release appears, Lithium waits this long for one at “Stop upgrading at” before grabbing the best it found; 0 grabs right away. Search now doesn't wait. Old releases are often dead torrents: leave the age empty to accept any.
          </p>
          </Section>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <SaveButton state={saving.state}>Save profile</SaveButton>
          </DialogFooter>
        </form>
        </DialogContent>
      </Dialog>
    </ServerSettingsLayout>
  )
}
