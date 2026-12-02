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
 * preview of where a sample movie, episode or album track would go, warning when Lithium wouldn't
 * recognize it. Tokens are named by whose value they are (see the server's `acquire::naming`).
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
  kind: 'movie' | 'show' | 'album'
  placeholder?: string
  value: string
  onChange: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState({ path: '', recognized: true, error: '' })

  const tokens = {
    movie: ['movie.title', 'movie.year', 'release.edition', 'release.quality', 'release.resolution', 'release.source', 'ids.tmdb', 'ids.imdb'],
    show: ['show.title', 'season.number', 'episode.number', 'episode.title', 'show.year', 'release.quality', 'release.resolution', 'episode.range', 'ids.tvdb', 'ids.imdb'],
    album: ['artist.name', 'album.title', 'album.year', 'disc.number', 'track.number', 'track.title', 'release.quality', 'ids.musicbrainz'],
  }[kind]

  /** What each token gives, for the sample movie (Dune), episode (Breaking Bad S01E02) or track (Muse, New Born). */
  const examples: Record<string, string> = {
    'movie.title': 'Dune',
    'movie.year': '2021',
    'show.title': 'Breaking Bad',
    'show.year': '2008',
    'season.number': '01 · {season.number:1} gives 1',
    'episode.number': '02 · {episode.number:1} gives 2',
    'episode.range': '02, or 02-03 for a double episode',
    'episode.title': 'Cat’s in the Bag',
    'artist.name': 'Muse',
    'album.title': 'Origin of Symmetry',
    'album.year': '2001',
    'disc.number': '1 · [{disc.number}-] only when there is one',
    'track.number': '01 · {track.number:3} gives 001',
    'track.title': 'New Born',
    'release.edition': 'Extended, Director’s Cut… (empty if none)',
    'release.quality': kind === 'movie' ? 'Blu-ray 2160p' : kind === 'show' ? 'HDTV 720p' : 'FLAC',
    'release.resolution': kind === 'movie' ? '2160p' : '720p',
    'release.source': 'Blu-ray, WEB-DL, HDTV…',
    'ids.tmdb': '438631',
    'ids.imdb': kind === 'movie' ? 'tt1160419' : 'tt0903747',
    'ids.tvdb': '81189',
    'ids.musicbrainz': 'a5efd1b3-…',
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
      const body = kind === 'movie' ? { movie_template: text } : kind === 'show' ? { episode_template: text } : { track_template: text }
      try {
        const shown = await unwrap(api().POST('/api/v1/settings/downloads/preview', { body }))
        setPreview({
          path: (kind === 'movie' ? shown.movie : kind === 'show' ? shown.episode : shown.track) ?? '',
          recognized: (kind === 'movie' ? shown.movie_recognized : kind === 'show' ? shown.episode_recognized : true) ?? true,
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
            Starts a folder:{' '}
            {kind === 'movie' ? '{movie.title}/{movie.title} → Dune/Dune' : kind === 'show' ? '{show.title}/{season.number} → Breaking Bad/01' : '{artist.name}/{album.title} → Muse/Origin of Symmetry'}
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
              → <span className="font-sans">Library folder</span>/{preview.path}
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
