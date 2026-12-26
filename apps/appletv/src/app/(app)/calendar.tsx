import { addDays, isoDay, weekStart } from '@lithium/core'
import { type CalendarKind, dayLabel, dayOfMonth, filterReleases, type Release, releaseIsMine, shortDay, weekday, weekReleases } from '@lithium/core/src/discover/calendar'
import type { Found } from '@lithium/core/src/discover/cache'
import { locale } from '@lithium/core/src/discover/tmdb'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, type ScrollViewInstance, StyleSheet, Text, TVFocusGuideView, useWindowDimensions, View, type ViewInstance } from 'react-native'
import { CalendarEntry } from '@/components/CalendarEntry'
import { Focusable } from '@/components/Focusable'
import { Page, PageTitle, useMain } from '@/components/Page'
import { Skeleton } from '@/components/Skeleton'
import { Switch } from '@/components/Switch'
import { Button, Notice, Pill, Select } from '@/components/ui'
import { Themed, useFocusArtwork } from '@/lib/artwork'
import { artistsOn } from '@/lib/calendar'
import { useProviders, useTileStatus } from '@/lib/discover'
import { useLanding } from '@/lib/landing'
import { useAllLibraries } from '@/lib/libraries'
import { useServers } from '@/lib/session'
import { storage } from '@/lib/storage'
import { colors, layout, px, radius, space, type, withAlpha } from '@/theme'
import { notesScroll } from '@/lib/scrolling'

const KINDS: { value: CalendarKind; label: string }[] = [
  { value: 'both', label: 'All' },
  { value: 'show', label: 'Shows' },
  { value: 'movie', label: 'Movies' },
  { value: 'music', label: 'Music' },
]
/** The last "Only my libraries" choice on this device. */
const MINE_KEY = 'calendarMine'
const COLUMN = px(300)

/**
 * The Calendar (web pages/calendar.tsx in TV mode): movies, episodes and albums coming out, a week at a
 * time, from the person's libraries or everything. The days sit side by side and slide left and right,
 * each scrolling on its own; focus lands on today.
 */
export default function Calendar() {
  const { pad } = useMain()
  const { height: screen } = useWindowDimensions()
  const { featureTitle } = useFocusArtwork()
  const { landing, arrive } = useLanding()
  const onFeature = useCallback((t: Found, on: boolean) => (on && arrive(), featureTitle(t, on)), [arrive, featureTitle])
  const { maxAge } = useProviders()
  const today = isoDay(new Date())
  const [start, setStart] = useState(weekStart(today))
  const [kind, setKind] = useState<CalendarKind>('both')
  const [genre, setGenre] = useState('')
  const [network, setNetwork] = useState('')
  const [savedMine, setSavedMine] = useState(true)
  useEffect(() => {
    void storage.get(MINE_KEY).then((v) => setSavedMine(v !== '0'), () => {})
  }, [])
  // Kids profiles see only what's here: the providers' schedules have no age ratings.
  const mine = maxAge !== null || savedMine
  const setMine = (on: boolean) => {
    setSavedMine(on)
    void storage.set(MINE_KEY, on ? '1' : '0').catch(() => {})
  }
  /** The releases of the week and kind they were loaded for: a render with another week waits for its own. */
  const [fetched, setFetched] = useState<{ releases: Release[]; needsKey: boolean; key: string } | undefined>(undefined)
  const loaded = fetched?.key === `${start} ${kind}` ? fetched : undefined
  const { status, checked } = useTileStatus(loaded?.releases.map((r) => r.title) ?? [])
  /** Albums are "mine" by artist: a new album is never in a library yet. */
  const libraries = useAllLibraries()
  const { apiFor } = useServers()
  const [artists, setArtists] = useState<Set<string>>()
  const needArtists = mine && kind !== 'movie' && kind !== 'show'
  useEffect(() => {
    if (!needArtists || !libraries.length) return
    let live = true
    void artistsOn(apiFor, libraries).then((ids) => live && setArtists(ids))
    return () => {
      live = false
    }
  }, [needArtists, libraries, apiFor])
  useEffect(() => {
    let live = true
    void weekReleases(start, kind, locale().region).then((week) => live && setFetched({ ...week, key: `${start} ${kind}` }))
    return () => {
      live = false
    }
  }, [start, kind])

  const releases = loaded?.releases ?? []
  const genres = [...new Set(releases.flatMap((r) => r.genres))].sort()
  const networks = [...new Set(releases.flatMap((r) => r.network ?? []))].sort()
  const shown = filterReleases(releases, { here: (r) => releaseIsMine(r, (t) => status(t).here, artists ?? new Set()), mine, genre, network })
  const days = Array.from({ length: 7 }, (_, n) => addDays(start, n))
  const waiting = !loaded || (mine && (!checked || (needArtists && !artists)))
  /** The strip reaches the bottom of the screen; each day scrolls on its own. */
  const strip = useRef<ViewInstance>(null)
  const [height, setHeight] = useState(px(320))
  const fit = () => strip.current?.measureInWindow((_x, y) => setHeight(Math.max(px(320), screen - y - layout.mainPadY)))
  const scroller = useRef<ScrollViewInstance>(null)
  // The strip starts on today.
  const todayAt = days.indexOf(today)
  useEffect(() => {
    if (!waiting && todayAt > 0) scroller.current?.scrollTo({ x: todayAt * (COLUMN + space[2]), animated: false })
  }, [waiting, start, todayAt])
  const week = (to: string) => () => {
    setStart(to)
    setGenre('')
    setNetwork('')
  }
  /** Right past Sunday or Left past Monday moves a week (web onStripKey); focus then lands on its first or last day. */
  const [want, setWant] = useState<'first' | 'last' | null>(null)
  const step = (forward: boolean) => {
    setWant(forward ? 'first' : 'last')
    week(addDays(start, forward ? 7 : -7))()
  }
  useEffect(() => {
    if (waiting || !want) return
    const timer = setTimeout(() => setWant(null), 500)
    return () => clearTimeout(timer)
  }, [waiting, want])
  const wantDay = want === 'first' ? days[0] : want === 'last' ? days[6] : null
  const wantOn = wantDay ? (want === 'first' ? shown.find((r) => r.date === wantDay) : shown.findLast((r) => r.date === wantDay)) : undefined
  const muted = [type.bodySm, { color: colors.muted }]
  /** The first entry focus lands on: today's, else the week's first. */
  const landOn = waiting ? null : (shown.find((r) => r.date === today) ?? (todayAt < 0 ? shown[0] : undefined))

  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: space[4] }}>
          <View style={{ gap: space[2] }}>
            <PageTitle>Calendar</PageTitle>
            <Text style={[type.body, { color: colors.muted }]}>{mine ? 'New episodes, movies and albums from your libraries.' : 'Everything coming out, most popular first.'}</Text>
          </View>
          <View accessibilityLabel="Week" style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Button ghost accessibilityLabel="Previous week" icon={<ChevronLeft size={px(16)} color={colors.foreground} />} onPress={week(addDays(start, -7))} />
            <Button ghost small label="This week" selected={start === weekStart(today)} onPress={week(weekStart(today))} />
            <Button ghost accessibilityLabel="Next week" icon={<ChevronRight size={px(16)} color={colors.foreground} />} onPress={week(addDays(start, 7))} />
            <Text style={[...muted, { marginLeft: space[2], fontVariant: ['tabular-nums'] }]}>
              {shortDay(start)} – {shortDay(addDays(start, 6))}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
          <View accessibilityLabel="Kind" style={{ flexDirection: 'row', gap: space[2] }}>
            {KINDS.map((k) => (
              <Pill
                key={k.value}
                label={k.label}
                on={kind === k.value}
                onPress={() => {
                  setKind(k.value)
                  setGenre('')
                  setNetwork('')
                }}
              />
            ))}
          </View>
          {genres.length > 0 && <Select label="Genre" minWidth={px(160)} value={genre} onChange={setGenre} options={[{ value: '', label: 'All genres' }, ...genres.map((g) => ({ value: g, label: g }))]} />}
          {kind !== 'movie' && kind !== 'music' && networks.length > 0 && <Select label="Network" minWidth={px(160)} value={network} onChange={setNetwork} options={[{ value: '', label: 'All networks' }, ...networks.map((n) => ({ value: n, label: n }))]} />}
          {maxAge === null && (
            <Focusable accessibilityRole="switch" accessibilityLabel="Only my libraries" accessibilityState={{ checked: mine }} onPress={() => setMine(!mine)} style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[1] }}>
              <Text style={muted}>Only my libraries</Text>
              <Switch on={mine} />
            </Focusable>
          )}
        </View>

        {loaded?.needsKey && <Notice title="Movies need a TMDB key." body="Add a TMDB key in your server’s settings, under Posters and info (or ask the person who runs it). Until then, the calendar lists shows only." />}

        {waiting ? (
          <View accessibilityState={{ busy: true }} style={{ marginHorizontal: -pad, paddingHorizontal: pad, flexDirection: 'row', gap: space[2], overflow: 'hidden' }}>
            {days.map((d) => (
              <Skeleton key={d} style={{ height: px(160), width: COLUMN, borderRadius: radius.xl }} />
            ))}
          </View>
        ) : !shown.length && !mine ? (
          <Notice title="Nothing found for this week." body="The providers may be out of reach; try again later." />
        ) : (
          <>
            {!shown.length && (
              <View style={{ marginTop: -space[4], flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[4], rowGap: space[2] }}>
                <Text style={muted}>Nothing coming for your libraries this week.</Text>
                {maxAge === null && <Button small label="Show everything" onPress={() => setMine(false)} />}
              </View>
            )}
            <View ref={strip} onLayout={fit} collapsable={false}>
            <TVFocusGuideView autoFocus key={start} style={{ height, marginHorizontal: -pad }}>
              <ScrollView ref={scroller} horizontal {...notesScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2], paddingHorizontal: pad, paddingBottom: space[3] }}>
                <WeekEdge label="Previous week" onReach={() => step(false)} />
                {days.map((day) => {
                  const list = shown.filter((r) => r.date === day)
                  const isToday = day === today
                  return (
                    <View key={day} accessibilityLabel={dayLabel(day)} style={{ width: COLUMN, padding: space[1.5] }}>
                      {/* The artwork's colours in their own layers: a recolour redraws these, not the day's titles. */}
                      <Themed>
                        {(theme) => (
                          <>
                            <View style={[StyleSheet.absoluteFill, { borderRadius: radius.xl, backgroundColor: theme.surface, borderWidth: isToday ? 1 : 0, borderColor: withAlpha(theme.accent, 0.6) }]} />
                            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[2], paddingHorizontal: space[2.5], paddingTop: space[1.5], paddingBottom: space[2] }}>
                              <Text style={[type.label, { textTransform: 'uppercase', letterSpacing: 0.025 * px(12), color: isToday ? theme.accent : colors.muted }]}>{weekday(day)}</Text>
                              <Text style={[type.titleSm, { fontVariant: ['tabular-nums'], color: isToday ? theme.accent : colors.foreground }]}>{dayOfMonth(day)}</Text>
                            </View>
                          </>
                        )}
                      </Themed>
                      <DayItems>
                        {list.length ? (
                          list.map((r) => <CalendarEntry key={r.title.ref} title={r.title} status={status(r.title)} onFeature={onFeature} autoFocus={(landing && r === landOn) || (!!wantOn && r === wantOn)} />)
                        ) : (
                          // An empty day takes focus itself, so the remote walks through the whole week.
                          <Focusable accessibilityLabel={`${dayLabel(day)}: nothing`} hasTVPreferredFocus={(landing && isToday) || day === wantDay} onFocus={arrive} radius={radius.md} style={{ paddingHorizontal: space[2.5], paddingBottom: space[1] }}>
                            <Text style={muted}>Nothing</Text>
                          </Focusable>
                        )}
                      </DayItems>
                    </View>
                  )
                })}
                <WeekEdge label="Next week" onReach={() => step(true)} />
              </ScrollView>
            </TVFocusGuideView>
            </View>
          </>
        )}
      </View>
    </Page>
  )
}

/**
 * A day's entries, scrolling on their own (shrunk to the column: never taller than the screen), then a focus guide over the column's space below them that hands
 * focus to the last one: tvOS looks straight across, so Left/Right from an entry lower than all of a
 * shorter day's would skip that day (web moveFocus takes the nearest).
 */
function DayItems({ children }: { children: ReactNode }) {
  const [last, setLast] = useState<ViewInstance | null>(null)
  return (
    <>
      {Array.isArray(children) ? (
        <ScrollView {...notesScroll} style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: space[1], padding: space[1] }}>
          {children.slice(0, -1)}
          <View ref={setLast} collapsable={false}>{children.at(-1)}</View>
        </ScrollView>
      ) : (
        // A lone "Nothing" stays out of a ScrollView, which would clip its focus ring.
        <View ref={setLast} collapsable={false}>{children}</View>
      )}
      <TVFocusGuideView destinations={last ? [last] : []} style={{ flex: 1 }} />
    </>
  )
}

/** An unseen stop at an end of the week's strip: reaching it with the remote moves a week. */
function WeekEdge({ label, onReach }: { label: string; onReach: () => void }) {
  return (
    <Focusable ring={false} accessibilityLabel={label} onFocus={onReach} style={{ width: 1, alignSelf: 'stretch' }}>
      {null}
    </Focusable>
  )
}
