// Props: `id`, `label`, `kind`, `placeholder?`, `value`/`onChange` (Vue `v-model`).
import { unwrap } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'

const tooltip =
  'pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max max-w-64 -translate-x-1/2 rounded-md border bg-surface-raised px-3 py-1.5 text-xs text-foreground shadow-lg group-hover:block group-focus-within:block'

/**
 * A naming template: the text field, buttons that insert tokens where the cursor is, and a live
 * preview of where a sample movie or episode would go, warning when Lithium wouldn't recognize it.
 */
export default function TemplateField({
  id,
  label,
  kind,
  placeholder,
  value,
  onChange,
}: {
  id: string
  label: string
  kind: 'movie' | 'show'
  placeholder?: string
  value: string
  onChange: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState({ path: '', recognized: true, error: '' })

  const tokens =
    kind === 'movie'
      ? ['title', 'year', 'edition', 'quality', 'resolution', 'source', 'tmdb', 'imdb']
      : ['show', 'season', 'episode', 'episode_title', 'year', 'quality', 'resolution', 'episodes', 'tvdb', 'imdb']

  /** What each token gives, for the sample movie (Dune) or episode (Breaking Bad S01E02). */
  const examples: Record<string, string> = {
    title: 'Dune',
    show: 'Breaking Bad',
    year: kind === 'movie' ? '2021' : '2008',
    edition: 'Extended, Director’s Cut… (empty if none)',
    quality: kind === 'movie' ? 'Blu-ray 2160p' : 'HDTV 720p',
    resolution: kind === 'movie' ? '2160p' : '720p',
    source: 'Blu-ray, WEB-DL, HDTV…',
    season: '01 · {season:1} gives 1',
    episode: '02 · {episode:1} gives 2',
    episodes: '02, or 02-03 for a double episode',
    episode_title: 'Cat’s in the Bag',
    tmdb: '438631',
    imdb: kind === 'movie' ? 'tt1160419' : 'tt0903747',
    tvdb: '81189',
  }

  function insert(text: string) {
    const field = input.current
    const start = field?.selectionStart ?? value.length
    const end = field?.selectionEnd ?? value.length
    onChange(value.slice(0, start) + text + value.slice(end))
    // After the new value renders.
    setTimeout(() => {
      field?.focus()
      field?.setSelectionRange(start + text.length, start + text.length)
    })
  }

  useEffect(() => {
    const timer = setTimeout(async () => {
      const text = value.trim() || placeholder || ''
      if (!text) return setPreview({ path: '', recognized: true, error: '' })
      const body = kind === 'movie' ? { movie_template: text } : { episode_template: text }
      try {
        const shown = await unwrap(api().POST('/api/v1/settings/downloads/preview', { body }))
        setPreview({
          path: (kind === 'movie' ? shown.movie : shown.episode) ?? '',
          recognized: (kind === 'movie' ? shown.movie_recognized : shown.episode_recognized) ?? true,
          error: '',
        })
      } catch (e) {
        setPreview({ path: '', recognized: true, error: (e as Error).message })
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [value, placeholder, kind])

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input ref={input} id={id} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} placeholder={placeholder} className="h-11 font-mono text-sm" />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Insert into ${label}`}>
        {tokens.map((token) => (
          <span key={token} className="group relative">
            <button
              type="button"
              className="rounded-full border px-2.5 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
              aria-describedby={`${id}-${token}-example`}
              onClick={() => insert(`{${token}}`)}
            >
              {token}
            </button>
            <span id={`${id}-${token}-example`} role="tooltip" className={tooltip}>
              e.g. {examples[token]}
            </span>
          </span>
        ))}
        <span className="group relative">
          <button
            type="button"
            className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
            aria-describedby={`${id}-folder-example`}
            onClick={() => insert('/')}
          >
            / folder
          </button>
          <span id={`${id}-folder-example`} role="tooltip" className={tooltip}>
            Starts a folder: {kind === 'movie' ? '{title}/{title} → Dune/Dune' : '{show}/{season} → Breaking Bad/01'}
          </span>
        </span>
      </div>
      {preview.error ? (
        <p className="text-sm text-danger" role="alert">
          {preview.error}
        </p>
      ) : (
        preview.path && (
          <>
            <p className="truncate font-mono text-sm text-muted-foreground" title={preview.path}>
              → {preview.path}
            </p>
            {!preview.recognized && (
              <p className="text-sm text-warning" role="status">
                Lithium won’t recognize {kind === 'movie' ? 'the movie' : 'episodes'} laid out like this.{' '}
                {kind === 'movie' ? 'Keep the title and year in the name or folder.' : 'Put the season in a folder, or S{season}E{episode} in the name.'}
              </p>
            )}
          </>
        )
      )}
    </div>
  )
}
