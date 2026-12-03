import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { ArrowDown, ArrowUp, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SettingsCard, { CardIcon } from '@/components/SettingsCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { BANDS, type Equalizer, equalizers, loadEqualizer, MAX_GAIN, OFF, PRESETS, presetCurve, setEqualizer } from '@/lib/equalizer'
import { activeKey, api } from '@/lib/servers'
import { cn } from '@/lib/utils'

const hz = (f: number) => (f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`)
const db = (gain: number) => `${gain > 0 ? '+' : ''}${gain} dB`

/** A preset id from its name: lowercase words joined by dashes, made unique. */
function presetId(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'preset'
  return `${slug}-${Date.now().toString(36).slice(-5)}`
}

/** The account's equalizer: on or off, the preset for all music, its curve, and presets by music style. */
export default function EqualizerCard() {
  const server = activeKey() ?? ''
  const all = equalizers.use()
  const eq = all[server] ?? OFF
  const [genres, setGenres] = useState<Schemas['Genre'][]>([])
  const [naming, setNaming] = useState<string | null>(null)
  const list = useId()
  useEffect(() => {
    if (!server) return
    loadEqualizer(server)
    void unwrap(api(server).GET('/api/v1/music/genres')).then(setGenres, () => {})
  }, [server])

  const change = (next: Equalizer) => setEqualizer(server, next, (e) => toast.error(e.message))
  const presets = [...PRESETS, ...(eq.custom ?? [])]
  const presetName = (id: string) => (id === 'custom' ? 'Custom' : (presets.find((p) => p.id === id)?.name ?? 'Flat'))
  const options = [...presets.map((p) => ({ value: p.id, label: p.name })), { value: 'custom', label: 'Custom (your own curve)' }]
  const curve = presetCurve(eq, eq.preset)
  const own = eq.custom?.find((p) => p.id === eq.preset)
  // Moving a slider makes the curve your own (from the preset it started from).
  const setBand = (index: number | 'preamp', gain: number) => {
    const bands = [...curve.bands]
    let preamp = curve.preamp
    if (index === 'preamp') preamp = gain
    else bands[index] = gain
    change({ ...eq, preset: 'custom', bands, preamp })
  }
  const saveAs = (name: string) => {
    const id = presetId(name)
    change({ ...eq, preset: id, custom: [...(eq.custom ?? []), { id, name: name.trim(), bands: curve.bands, preamp: curve.preamp }] })
    setNaming(null)
  }
  const removeOwn = (id: string) =>
    change({
      ...eq,
      preset: eq.preset === id ? 'flat' : eq.preset,
      custom: (eq.custom ?? []).filter((p) => p.id !== id),
      styles: (eq.styles ?? []).map((s) => (s.preset === id ? { ...s, preset: 'flat' } : s)),
    })
  const styles = eq.styles ?? []
  const setStyles = (next: Equalizer['styles']) => change({ ...eq, styles: next })
  const move = (index: number, by: number) => {
    const next = [...styles]
    next.splice(index + by, 0, ...next.splice(index, 1))
    setStyles(next)
  }

  const status = eq.enabled ? [presetName(eq.preset), styles.length ? `${styles.length} ${styles.length === 1 ? 'style' : 'styles'}` : null, eq.genre_presets ? 'genre presets' : null].filter(Boolean).join(' · ') : 'Off'
  return (
    <SettingsCard icon={<CardIcon><SlidersHorizontal /></CardIcon>} title="Equalizer" status={status}>
      <label className="flex cursor-pointer items-start justify-between gap-6">
        <span>
          <span className="block font-semibold">Equalizer</span>
          <span className="mt-1 block text-sm text-muted-foreground">Shapes the sound of the music you play here, on every device you use. Not when casting, nor in the Android and Apple TV apps’ own players.</span>
        </span>
        <Switch checked={eq.enabled} onCheckedChange={(enabled) => change({ ...eq, enabled })} aria-label="Equalizer" />
      </label>

      <fieldset disabled={!eq.enabled} className="flex flex-col gap-4 disabled:opacity-50">
        <legend className="sr-only">For all music</legend>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium">For all music</span>
          <Choice className="w-56" value={eq.preset} onChange={(preset) => change({ ...eq, preset })} options={options} aria-label="Preset for all music" />
          {own && (
            <Button variant="ghost" size="sm" onClick={() => removeOwn(own.id)}>
              <Trash2 /> Delete {own.name}
            </Button>
          )}
        </div>

        {/* A graphic equalizer: the preamp, then a column per band, low to high, with the 0 dB line across. */}
        <div role="group" aria-label="Curve" className="flex max-w-full self-start overflow-x-auto rounded-lg bg-background/50 px-2 py-3">
          <div aria-hidden className="flex flex-col items-end gap-2 pr-2 text-[0.7rem] text-muted-foreground tabular-nums">
            <span className="h-4">dB</span>
            <span className="flex h-40 flex-col justify-between py-1.5">
              <span>+{MAX_GAIN}</span>
              <span>0</span>
              <span>−{MAX_GAIN}</span>
            </span>
            <span className="h-4" />
          </div>
          {[{ key: 'preamp' as const, short: 'Pre', label: 'Preamp', gain: curve.preamp }, ...BANDS.map((f, i) => ({ key: i as number | 'preamp', short: f >= 1000 ? `${f / 1000}k` : String(f), label: hz(f), gain: curve.bands[i] ?? 0 }))].map(({ key, short, label, gain }) => (
            <label key={key} className={cn('flex w-11 shrink-0 flex-col items-center gap-2', key === 'preamp' && 'mr-2 border-r pr-2')}>
              <span className={cn('h-4 text-xs tabular-nums', gain === 0 ? 'text-muted-foreground' : 'text-foreground')}>{gain > 0 ? `+${gain}` : gain}</span>
              <span className="relative flex h-40 w-full justify-center">
                <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-border" />
                <input
                  type="range"
                  min={-MAX_GAIN}
                  max={MAX_GAIN}
                  step={1}
                  value={gain}
                  onChange={(e) => setBand(key, Number(e.target.value))}
                  aria-label={`${label} gain`}
                  aria-valuetext={db(gain)}
                  className="relative h-full w-5 accent-primary [direction:rtl] [writing-mode:vertical-lr]"
                />
              </span>
              <span className="h-4 text-xs text-muted-foreground">{short}</span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => change({ ...eq, preset: 'flat' })}>
            Flat
          </Button>
          {naming === null ? (
            <Button variant="secondary" size="sm" onClick={() => setNaming('')}>
              Save as my preset…
            </Button>
          ) : (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (naming.trim()) saveAs(naming)
              }}
            >
              <Input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Name" maxLength={60} aria-label="Preset name" className="h-8 w-48" />
              <Button type="submit" size="sm" disabled={!naming.trim()}>
                Save
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Cancel" onClick={() => setNaming(null)}>
                <X />
              </Button>
            </form>
          )}
        </div>
      </fieldset>

      <fieldset disabled={!eq.enabled} className="flex flex-col gap-3 border-t pt-5 disabled:opacity-50">
        <legend className="sr-only">By music style</legend>
        <div>
          <h3 className="font-semibold">By music style</h3>
          <p className="mt-1 text-sm text-muted-foreground">A song of a style plays with its preset, from the genres in its file. The first style that matches wins.</p>
        </div>
        <datalist id={list}>
          {genres.map((g) => (
            <option key={g.genre} value={g.genre}>{`${g.tracks} songs`}</option>
          ))}
        </datalist>
        {styles.length > 0 && (
          <ol className="flex flex-col gap-2">
            {styles.map((style, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2">
                <Input
                  list={list}
                  value={style.genre}
                  onChange={(e) => setStyles(styles.map((s, i) => (i === index ? { ...s, genre: e.target.value } : s)))}
                  placeholder="Genre, e.g. Rock"
                  maxLength={60}
                  aria-label={`Style ${index + 1}`}
                  className="h-9 w-48"
                />
                <Choice className="w-48" value={style.preset} onChange={(preset) => setStyles(styles.map((s, i) => (i === index ? { ...s, preset } : s)))} options={options.filter((o) => o.value !== 'custom')} aria-label={`Preset for style ${index + 1}`} />
                <Button variant="ghost" size="icon" className="size-9" aria-label={`Move style ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon" className="size-9" aria-label={`Move style ${index + 1} down`} disabled={index === styles.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown />
                </Button>
                <Button variant="ghost" size="icon" className="size-9" aria-label={`Remove style ${index + 1}`} onClick={() => setStyles(styles.filter((_, i) => i !== index))}>
                  <X />
                </Button>
              </li>
            ))}
          </ol>
        )}
        <Button variant="secondary" size="sm" className="self-start" disabled={styles.length >= 50} onClick={() => setStyles([...styles, { genre: genres.find((g) => !styles.some((s) => s.genre === g.genre))?.genre ?? '', preset: 'flat' }])}>
          <Plus /> Add a style
        </Button>
        {genres.length === 0 && <p className="text-sm text-muted-foreground">No genres found in your music yet: they’re read from the files in the background.</p>}
        <label className="mt-2 flex cursor-pointer items-start justify-between gap-6">
          <span>
            <span className="block text-sm font-medium">Use the genre presets</span>
            <span className="mt-1 block text-sm text-muted-foreground">Songs of a genre with a preset of its own (Rock, Jazz, Hip-hop…) play with it, after your styles above; others play with the preset for all music.</span>
          </span>
          <Switch checked={!!eq.genre_presets} onCheckedChange={(genre_presets) => change({ ...eq, genre_presets })} aria-label="Use the genre presets" />
        </label>
      </fieldset>
    </SettingsCard>
  )
}
