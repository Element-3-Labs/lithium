// Props: `id`, `label`, `kind`, `placeholder?`, `value`/`onChange` (Vue `v-model`).
import { unwrap } from '@lithium/core'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { matchingTokens, tokenAt } from '@/lib/templateTokens'
import { cn } from '@/lib/utils'

/**
 * A naming template: the text field, a token picker that opens on `{` where the cursor is, and a live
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

  /** The picker: open while a `{` is being typed, the tokens that fit, the one highlighted. */
  const [typing, setTyping] = useState<{ start: number; query: string } | null>(null)
  const [highlighted, setHighlighted] = useState(0)
  const choices = typing ? matchingTokens(tokens, typing.query) : []
  const open = choices.length > 0
  const follow = (text: string, caret: number) => {
    setTyping(tokenAt(text, caret))
    setHighlighted(0)
  }

  /** Puts `token` in place of what's typed after `{`, closed, and the cursor after it. */
  function choose(token: string) {
    const field = input.current
    if (!typing || !field) return
    const caret = field.selectionStart ?? value.length
    const after = value.slice(caret).startsWith('}') ? value.slice(caret + 1) : value.slice(caret)
    const text = `{${token}}`
    onChange(value.slice(0, typing.start) + text + after)
    setTyping(null)
    const at = typing.start + text.length
    // After the new value renders.
    setTimeout(() => {
      field.focus()
      field.setSelectionRange(at, at)
    })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlighted((highlighted + step + choices.length) % choices.length)
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      choose(choices[highlighted]!)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setTyping(null)
    }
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
      <div className="relative">
        {/* The pattern starts in the library's folder: shown as a fixed start the person can't edit. */}
        <div className="flex">
          <span aria-hidden className="flex shrink-0 items-center rounded-l-md border border-r-0 border-input bg-surface-raised px-3 text-sm text-muted-foreground">
            Library folder /
          </span>
        <Input
          ref={input}
          id={id}
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            follow(e.target.value, e.target.selectionStart ?? e.target.value.length)
          }}
          onKeyDown={onKeyDown}
          onClick={(e) => follow(value, e.currentTarget.selectionStart ?? value.length)}
          onBlur={() => setTyping(null)}
          spellCheck={false}
          placeholder={placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-tokens`}
          aria-activedescendant={open ? `${id}-token-${highlighted}` : undefined}
          aria-describedby={`${id}-hint`}
          className="h-11 min-w-0 flex-1 rounded-l-none font-mono text-sm"
        />
        </div>
        {open && (
          <ul id={`${id}-tokens`} role="listbox" aria-label="Tokens" className="absolute top-full left-0 z-20 mt-1 max-h-72 w-full max-w-md overflow-y-auto rounded-md border bg-surface-raised p-1 shadow-lg">
            {choices.map((token, index) => (
              <li
                key={token}
                id={`${id}-token-${index}`}
                role="option"
                aria-selected={index === highlighted}
                // Before the field loses focus: the click picks it.
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(token)
                }}
                onMouseEnter={() => setHighlighted(index)}
                className={cn('flex cursor-pointer items-baseline justify-between gap-4 rounded-sm px-2.5 py-1.5', index === highlighted && 'bg-foreground/10')}
              >
                <span className="font-mono text-sm">{token}</span>
                <span className="truncate text-xs text-muted-foreground">{examples[token]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        A path inside the library’s folder. Type <kbd className="font-mono">{'{'}</kbd> to insert a token, and <kbd className="font-mono">/</kbd> to start a folder (
        {kind === 'movie' ? '{movie.title}/{movie.title} → Dune/Dune' : kind === 'show' ? '{show.title}/{season.number} → Breaking Bad/01' : '{artist.name}/{album.title} → Muse/Origin of Symmetry'}).
      </p>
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
