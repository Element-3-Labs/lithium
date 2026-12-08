import type { NextAiring as Next } from '@lithium/core/src/discover/cache'
import { upcoming } from '@lithium/core/src/discover/tvmaze'
import { CalendarClock } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { colors, px, space, type } from '@/theme'

/** "12 Jan 2027" for a `YYYY-MM-DD` day (read as a local day, not UTC). */
export const airDay = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { dateStyle: 'medium' })

/** A show's next episode and next season, in a line or two (web components/NextAiring.tsx). */
export function NextAiring({ next }: { next: Next }) {
  const { episode, season } = next
  const line = (children: React.ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <CalendarClock size={px(16)} color={colors.info} />
      <Text style={[type.bodySm, { color: colors.foreground }]}>{children}</Text>
    </View>
  )
  return (
    <View style={{ gap: space[1] }}>
      {episode &&
        line(
          <>
            <Text style={{ fontWeight: '500' }}>Next episode:</Text>
            {` S${episode.season} · E${episode.number ?? '?'}${episode.title ? ` “${episode.title}”` : ''}`}
            {episode.airdate ? <Text style={{ color: colors.muted }}>{` on ${airDay(episode.airdate)}`}</Text> : null}
          </>,
        )}
      {season &&
        line(
          <>
            <Text style={{ fontWeight: '500' }}>{`Season ${season.number}`}</Text>
            <Text style={{ color: colors.muted }}>{season.premiere ? ` premieres ${airDay(season.premiere)}` : ' announced'}</Text>
          </>,
        )}
    </View>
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
