import type { Schemas } from '@lithium/api-client'
import { formatBytes, languageName, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { browserCapabilities } from '@/lib/capabilities'
import { offlinePrefs } from '@/lib/offline/actions'
import type { Quality, VideoChoices } from '@/lib/offline/catalog'
import { offlineStore } from '@/lib/offline/store'
import { api, entry } from '@/lib/servers'
import { cn } from '@/lib/utils'

type Choices = Schemas['OfflineChoices']
const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? 'und') === (b ?? 'und')

/** The choice to start from: the last one on this device, else the person's audio language (and the files' own) and subtitle settings. */
export function startingChoices(server: string, available: Choices): VideoChoices {
  const user = entry(server)?.user
  const has = (code: string | null | undefined) => available.audio.some((a) => same(a.language, code))
  const last = offlinePrefs.get().choices
  if (last) {
    const audio = last.audio.filter(has)
    return { ...last, audio: audio.length ? audio : [available.audio[0]?.language ?? 'und'] }
  }
  const original = available.audio.find((a) => a.default) ?? available.audio[0]
  const audio = [...new Set([user?.audio_language, original?.language].filter((c): c is string => !!c && has(c)))]
  const mode = user?.subtitle_mode ?? 'forced'
  return {
    audio: audio.length ? audio : [original?.language ?? 'und'],
    subtitles: mode === 'off' ? 'none' : mode === 'always' ? 'chosen' : 'forced',
    subtitleLanguages: mode === 'always' && user?.subtitle_language ? [user.subtitle_language] : [],
  }
}

/**
 * What a video keeps offline: its audio languages, subtitles and quality, with the size it takes.
 * For a show or season, the choice applies to every episode it keeps.
 */
export default function OfflineChoicesDialog({
  open,
  onOpenChange,
  server,
  id,
  title,
  quality: startQuality,
  choices: start,
  action,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  server: string
  id: number
  title: string
  quality: Quality
  /** The choice to edit (a kept video), else the starting one. */
  choices: VideoChoices | null
  action: string
  onConfirm: (quality: Quality, choices: VideoChoices) => void
}) {
  const [available, setAvailable] = useState<Choices | null>(null)
  const [error, setError] = useState('')
  const [choices, setChoices] = useState<VideoChoices | null>(start)
  const [quality, setQuality] = useState<Quality>(startQuality === '1080p' ? '720p' : startQuality)
  const [free, setFree] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    setError('')
    void offlineStore()?.usage().then((u) => setFree(u.free), () => {})
    const body = { capabilities: browserCapabilities(), keep: offlinePrefs.get().keep ?? undefined }
    unwrap(api(server).POST('/api/v1/offline/items/{id}/choices', { params: { path: { id } }, body })).then(
      (got) => {
        setAvailable(got)
        setChoices((c) => c ?? startingChoices(server, got))
      },
      (e: Error) => setError(e.message),
    )
  }, [open, server, id])

  const toggleAudio = (code: string, on: boolean) =>
    setChoices((c) => c && { ...c, audio: on ? [...c.audio, code] : c.audio.filter((a) => !same(a, code)) })
  const toggleSubtitle = (code: string, on: boolean) =>
    setChoices((c) => c && { ...c, subtitleLanguages: on ? [...c.subtitleLanguages, code] : c.subtitleLanguages.filter((a) => !same(a, code)) })

  const audioBytes = available?.audio.filter((a) => choices?.audio.some((c) => same(c, a.language))).reduce((sum, a) => sum + a.bytes, 0) ?? 0
  const size = available ? available.video_bytes + audioBytes : 0
  // Subtitle languages, once each (full ones; forced come with "Forced only").
  const subtitleLanguages = [...new Map((available?.subtitles ?? []).filter((s) => !s.forced).map((s) => [s.language ?? 'und', s])).values()]
  const burned = (available?.subtitles ?? []).some(
    (s) => s.image && (choices?.subtitles === 'chosen' ? !s.forced && choices.subtitleLanguages.some((c) => same(c, s.language)) : choices?.subtitles === 'forced' && s.forced),
  )
  const valid = !!choices?.audio.length && (choices.subtitles !== 'chosen' || choices.subtitleLanguages.length > 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keep “{title}” offline</DialogTitle>
          <DialogDescription>
            {available && available.titles > 1 ? `For its ${available.titles} episodes, and the ones that come later. ` : ''}
            Languages a title doesn’t have are skipped.
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-danger">{error}</p>}
        {!available && !error && <p className="text-sm text-muted-foreground" role="status">Reading its languages…</p>}
        {available && choices && (
          <form
            id="offline-choices"
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              if (valid) onConfirm(quality, choices)
            }}
          >
            <fieldset className="flex flex-col gap-1" data-arrival>
              <legend className="mb-2 text-sm font-medium">Audio</legend>
              {available.audio.map((a, i) => (
                <label key={a.language ?? 'und'} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2">
                  <input
                    type="checkbox"
                    autoFocus={i === 0}
                    checked={choices.audio.some((c) => same(c, a.language))}
                    onChange={(e) => toggleAudio(a.language ?? 'und', e.target.checked)}
                    className="size-4 accent-[var(--primary)]"
                  />
                  <span className="flex-1">
                    {languageName(a.language) ?? 'Unknown language'}
                    {a.default && <span className="text-muted-foreground"> (original)</span>}
                    <span className="block text-sm text-muted-foreground">
                      {a.format}
                      {a.converted ? ' → AAC' : ''}
                      {available.titles > 1 && a.titles < available.titles ? ` · ${a.titles} of ${available.titles}` : ''}
                    </span>
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">{formatBytes(a.bytes)}</span>
                </label>
              ))}
              {!available.audio.length && <p className="text-sm text-muted-foreground">No audio tracks.</p>}
            </fieldset>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-2 text-sm font-medium">Subtitles</legend>
              {!available.subtitles.length && <p className="text-sm text-muted-foreground">No subtitles in its files.</p>}
              {!!available.subtitles.length &&
                (
                  [
                    ['none', 'None'],
                    ['forced', 'Forced only', 'Lines in another language than the audio'],
                    ['chosen', 'Choose languages'],
                  ] as const
                ).map(([value, label, help]) => (
                <label key={value} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2">
                  <input type="radio" name="offline-subtitles" checked={choices.subtitles === value} onChange={() => setChoices({ ...choices, subtitles: value })} className="size-4 accent-[var(--primary)]" />
                  <span>
                    {label}
                    {help && <span className="block text-sm text-muted-foreground">{help}</span>}
                  </span>
                </label>
                ))}
              {!!available.subtitles.length && choices.subtitles === 'chosen' && (
                <div className="flex flex-col gap-1 pl-8">
                  {subtitleLanguages.map((s) => (
                    <label key={s.language ?? 'und'} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-1.5">
                      <input
                        type="checkbox"
                        checked={choices.subtitleLanguages.some((c) => same(c, s.language))}
                        onChange={(e) => toggleSubtitle(s.language ?? 'und', e.target.checked)}
                        className="size-4 accent-[var(--primary)]"
                      />
                      {languageName(s.language) ?? 'Unknown language'}
                      {s.image && <span className="text-sm text-muted-foreground">· burned into the picture</span>}
                    </label>
                  ))}
                  {!subtitleLanguages.length && <p className="text-sm text-muted-foreground">No subtitles in its files.</p>}
                </div>
              )}
              {burned && <p className="text-sm text-warning">Picture subtitles are burned in: the video is converted, which takes longer.</p>}
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Quality</legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['original', 'Same as the server', 'The picture as it is'],
                    ['720p', 'Save space', '720p, about 2 GB an hour'],
                  ] as const
                ).map(([value, label, help]) => (
                  <label key={value} className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-3', quality === value && 'border-primary')}>
                    <input type="radio" name="offline-quality" checked={quality === value} onChange={() => setQuality(value)} className="mt-1 size-4 accent-[var(--primary)]" />
                    <span>
                      <span className="font-medium">{label}</span>
                      <span className="block text-sm text-muted-foreground">{help}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </form>
        )}
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <p className="text-sm text-muted-foreground" role="status">
            {available && quality === 'original' ? `About ${formatBytes(size)}` : ''}
            {available && quality === 'original' && free != null ? ' · ' : ''}
            {free != null ? `${formatBytes(free)} free on this device` : ''}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form="offline-choices" disabled={!valid}>
              {action}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
