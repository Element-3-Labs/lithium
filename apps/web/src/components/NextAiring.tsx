import { CalendarClock } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { NextAiring as Next } from '@/lib/discover/cache'
import { upcoming } from '@/lib/discover/tvmaze'

/** "12 Jan 2027" for a `YYYY-MM-DD` day (read as a local day, not UTC). */
export const airDay = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { dateStyle: 'medium' })

/** A show's next episode and next season, in a line or two. */
export default function NextAiring({ next }: { next: Next }) {
  const { episode, season } = next
  return (
    <div className="flex flex-col gap-1 text-sm">
      {episode && (
        <p className="flex items-center gap-2">
          <CalendarClock aria-hidden className="size-4 text-info" />
          <span>
            <span className="font-medium">Next episode:</span> S{episode.season} · E{episode.number ?? '?'}
            {episode.title && <> “{episode.title}”</>}
            {episode.airdate && <span className="text-muted-foreground"> on {airDay(episode.airdate)}</span>}
          </span>
        </p>
      )}
      {season && (
        <p className="flex items-center gap-2">
          <CalendarClock aria-hidden className="size-4 text-info" />
          <span>
            <span className="font-medium">Season {season.number}</span>{' '}
            {season.premiere ? <span className="text-muted-foreground">premieres {airDay(season.premiere)}</span> : <span className="text-muted-foreground">announced</span>}
          </span>
        </p>
      )}
    </div>
  )
}

/** What airs next of a library show, from TVmaze by its TheTVDB or IMDb id; nothing when unknown or ended. */
export function UpcomingOf({ tvdb, imdb }: { tvdb?: string | null; imdb?: string | null }) {
  const [next, setNext] = useState<Next | null>(null)
  useEffect(() => {
    let live = true
    setNext(null)
    if (tvdb || imdb)
      upcoming(tvdb, imdb)
        .catch(() => null)
        .then((found) => live && setNext(found))
    return () => {
      live = false
    }
  }, [tvdb, imdb])
  return next && <NextAiring next={next} />
}
