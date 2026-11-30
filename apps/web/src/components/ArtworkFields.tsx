import type { Schemas } from '@lithium/api-client'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

const storages = [
  { value: 'cache', label: 'Keep on this server', hint: 'Recommended. Fast, and nothing is added to your folders.' },
  { value: 'media', label: 'Save next to your media files', hint: 'As poster.jpg and fanart.jpg, so Kodi, Jellyfin or Plex see them too.' },
  { value: 'none', label: 'Don’t keep', hint: 'Downloaded each time it’s shown. Uses no space; needs internet; slower.' },
] as const
const presets = [
  { value: 95, label: 'High', hint: 'about 350 KB per poster' },
  { value: 85, label: 'Balanced (recommended)', hint: 'about 200 KB per poster, looks the same' },
  { value: 70, label: 'Small', hint: 'about 120 KB per poster' },
  { value: null, label: 'Originals', hint: '1–3 MB per poster' },
] as const
const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'

/** Where a library keeps downloaded artwork, how much it is compressed, and NFO writing. */
export default function ArtworkFields(props: {
  storage: Schemas['ArtworkStorage']
  onStorageChange: (storage: Schemas['ArtworkStorage']) => void
  quality: number | null
  onQualityChange: (quality: number | null) => void
  writeNfo: boolean
  onWriteNfoChange: (writeNfo: boolean) => void
  className?: string
}) {
  const { storage, quality, writeNfo } = props
  const [custom, setCustom] = useState(() => !presets.some((p) => p.value === quality))

  return (
    <section aria-labelledby="artwork-heading" className={cn('flex flex-col gap-6 border-t pt-6', props.className)}>
      <div>
        <h3 id="artwork-heading" className="font-semibold">
          Artwork and info
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">Artwork and .nfo files already in your folders are always used first. Lithium only changes an .nfo when you fix a match, and then only its ids.</p>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Downloaded artwork</legend>
        {storages.map((option) => (
          <label key={option.value} className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-4', storage === option.value && 'border-primary')}>
            <input type="radio" value={option.value} checked={storage === option.value} onChange={() => props.onStorageChange(option.value)} className="mt-1 accent-[var(--primary)]" />
            <span>
              <span className="font-medium">{option.label}</span>
              <span className="block text-sm text-muted-foreground">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {storage !== 'none' && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Image quality</legend>
          <div className="flex flex-wrap gap-2">
            {presets.map((preset) => (
              <label key={String(preset.value)} className={pill} title={preset.hint}>
                <input
                  type="radio"
                  value={String(preset.value)}
                  checked={quality === preset.value}
                  onChange={() => {
                    props.onQualityChange(preset.value)
                    setCustom(false)
                  }}
                  className="sr-only"
                />
                {preset.label}
              </label>
            ))}
            <label className={pill}>
              <input
                type="checkbox"
                checked={custom}
                onChange={(e) => {
                  setCustom(e.target.checked)
                  if (e.target.checked) props.onQualityChange(quality ?? 85)
                }}
                className="sr-only"
              />
              Custom…
            </label>
          </div>
          {custom && (
            <div className="flex items-center gap-3">
              <Label htmlFor="artwork-quality">Quality</Label>
              <Input id="artwork-quality" value={quality ?? 85} type="number" min="40" max="100" required className="h-10 w-24" onChange={(e) => props.onQualityChange(Number(e.target.value))} />
              <span className="text-sm text-muted-foreground">40 to 100</span>
            </div>
          )}
          <p className="text-sm text-muted-foreground">{presets.find((p) => p.value === quality)?.hint ?? 'Higher is sharper and larger.'}. Changing it updates stored artwork in the background.</p>
        </fieldset>
      )}
      <label className="flex cursor-pointer items-start gap-3">
        <Switch checked={writeNfo} onCheckedChange={props.onWriteNfoChange} className="mt-0.5" />
        <span>
          <span className="font-medium">Also save info as .nfo files</span>
          <span className="block text-sm text-muted-foreground">For Kodi, Jellyfin and others. Only where no .nfo exists yet. A match you fix is always saved in a small .nfo, even with this off.</span>
        </span>
      </label>
    </section>
  )
}
