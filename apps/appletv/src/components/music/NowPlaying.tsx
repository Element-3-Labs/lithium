import type { Schemas } from '@lithium/api-client'
import { audioDetails, audioFormat, type Choice, currentLine, type Curve, entryPoster, formatDuration, hasCover, MAX_GAIN, nextIndex, previousIndex, SLEEP_MINUTES, sleepIn, sleepLabel, timeAgo } from '@lithium/core'
import { flatten, motion } from '@lithium/tokens'
import { Check, ChevronDown, ChevronUp, Info, type LucideIcon, MicVocal, Moon, SkipBack, SkipForward, Square } from 'lucide-react-native'
import { router } from 'expo-router'
import { type ComponentType, Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, type ScrollViewInstance, type StyleProp, StyleSheet, Text, type TextStyle, TVFocusGuideView, useWindowDimensions, View, type ViewInstance, type ViewStyle } from 'react-native'
import Animated, { Easing, SlideInDown, SlideOutDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { Switch } from '@/components/Switch'
import { MenuItem } from '@/components/ItemMenu'
import { IconButton, OtherAppsButton } from '@/components/player/Controls'
import { Scrubber } from '@/components/player/Scrubber'
import { Button } from '@/components/ui'
import { OwnColors, useOwnTheme, useTheme } from '@/lib/artwork'
import { coverAnimation, setCoverAnimation } from '@/lib/coverAnimation'
import { canHearBass } from '@/lib/membrane'
import { useLogo } from '@/lib/playerLogo'
import { useMenuKey } from '@/lib/menuKey'
import { artworkColors } from '@/lib/artworkColors'
import { nowPlaying, queue, queuePanel, sleepTimer } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, layout, px, radius, space, type, withAlpha } from '@/theme'
import { optionOf } from '@/visualizers/options'
import { BASE, MISSING, visualizerOf, visualizers } from '@/visualizers/registry'
import type { CoverProps, Option, Stage } from '@/visualizers/sdk'
import { Cover, type MusicBarProps, Names, PlayButton, QueueButtons } from './MusicBar'

type Lyrics = Schemas['Lyrics']

/** Behind music without a cover. */
const Smoke = MISSING.view.Backdrop!

/** Room for a focus ring in a scrolling column, which cuts what goes past it. */
const RING = layout.ring + layout.ringOffset

/** The panel open under the controls, kept for the next song. */
let lastPanel: 'details' | 'lyrics' | null = null

/** Where a song's lyrics stand (web LyricsStatus): its own being read, found, missing, or LRCLIB had none / failed. */
type LyricsStatus = 'checking' | 'found' | 'missing' | 'none' | 'failed'

/**
 * The song's lyrics from its server (web useLyrics). With `download`, a song without lyrics of its
 * own gets them from LRCLIB through the server (which keeps them).
 */
function useLyrics(itemId: number | undefined, download: boolean): { lyrics: Lyrics | null; status: LyricsStatus } {
  const { api } = useSession()
  const [lyrics, setLyrics] = useState<Lyrics | null>(null)
  const [status, setStatus] = useState<LyricsStatus>('checking')
  useEffect(() => {
    setLyrics(null)
    setStatus('checking')
    if (itemId == null) return
    let live = true
    api
      .GET('/api/v1/items/{id}/lyrics', { params: { path: { id: itemId } } })
      .then(({ data, response }) => live && (data ? (setLyrics(data), setStatus('found')) : setStatus(response.status === 404 ? 'missing' : 'failed')))
      .catch(() => live && setStatus('failed'))
    return () => {
      live = false
    }
  }, [api, itemId])
  useEffect(() => {
    if (!download || status !== 'missing' || itemId == null) return
    let live = true
    api
      .POST('/api/v1/items/{id}/lyrics', { params: { path: { id: itemId } } })
      .then(({ data, response }) => live && (data ? (setLyrics(data), setStatus('found')) : setStatus(response.status === 404 ? 'none' : 'failed')))
      .catch(() => live && setStatus('failed'))
    return () => {
      live = false
    }
  }, [download, status, api, itemId])
  return { lyrics, status }
}

/** What the Lyrics panel says while it has no words to show (web lyricsNote). */
function lyricsNote(status: LyricsStatus): string {
  if (status === 'none') return 'No lyrics found for this song.'
  if (status === 'failed') return 'Lyrics can’t be fetched right now.'
  return 'Looking for lyrics…'
}

/**
 * The playing song full screen (web components/player/NowPlaying.tsx in TV mode): its cover blurred
 * behind everything at 35%, the cover large beside its names, the timeline and every control, Play
 * focused. What's in the cover's square and behind it all is a visualizer's (`visualizers/`), none of which is known here by name. "About this song" and "Lyrics" open under the controls. Menu or the chevron put it away.
 */
export function NowPlaying(props: MusicBarProps & { detail: Schemas['ItemDetail'] | null; converted: boolean; /** The song's file, as it plays. */ url: string | null; itemId?: number; /** The preset it plays with, and its curve (null until known). */ equalizer: Choice | null; curve: Curve | null }) {
  const { width, height } = useWindowDimensions()
  const [panel, setPanelHere] = useState(lastPanel)
  const [sleepMenu, setSleepMenu] = useState(false)
  const [animationMenu, setAnimationMenu] = useState(false)
  const chosen = visualizerOf(coverAnimation.use())
  const { view } = chosen
  const setPanel = (next: typeof panel) => setPanelHere((lastPanel = next))
  const toggle = (which: NonNullable<typeof panel>) => setPanel(panel === which ? null : which)
  // Downloaded (LRCLIB) only while the Lyrics panel is open.
  const { lyrics, status: lyricsStatus } = useLyrics(props.itemId, panel === 'lyrics')
  const { title, paused, position, duration } = props
  // Music without a cover (none, one drawn by the server, or one that can't be had) has no poster at
  // all: the mark takes its place, the same from song to song (web NowPlaying). So does all music when the visualizer wants none.
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const onFail = (path: string) => setFailed((was) => new Set(was).add(path))
  const poster = !view.ignoresCovers && hasCover(props.poster) && !failed.has(props.poster) ? props.poster : null
  const state = queue.use()
  const Queue = state ? view.Queue : undefined
  /** Whose square it is, and so whose options. */
  const front = view.Cover || view.empty || Queue ? chosen : poster ? BASE : MISSING
  const middle = view.layout === 'middle'
  // Where the middle of the cover's square is on the screen.
  const screen = useRef<ViewInstance>(null)
  const side = useRef<ViewInstance>(null)
  const [centre, setCentre] = useState<{ x: number; y: number } | null>(null)
  const place = () => void (screen.current && side.current?.measureLayout(screen.current, (x, y, w, h) => setCentre({ x: x + w / 2, y: y + h / 2 })))
  const logo = useLogo()
  // The song's colours, kept while the next one's are read.
  const songColors = useRef(props.detail?.colors)
  if (props.detail) songColors.current = props.detail.colors
  const colored = artworkColors.use()
  // A converted song (HLS) can't be tapped: no switch, as on the web.
  const stage: Stage = { song: { title, poster, colors: (colored && songColors.current) || null }, playing: !paused, position, sound: canHearBass && !props.converted ? { url: props.url } : null }
  const theme = useOwnTheme(!poster ? (logo?.colors ?? null) : view.tinted ? (songColors.current ?? undefined) : undefined)
  const close = () => nowPlaying.set(false)
  useMenuKey(() => {
    if (queuePanel.get()) return false
    if (sleepMenu) setSleepMenu(false)
    else if (animationMenu) setAnimationMenu(false)
    else close()
    return true
  })
  const cover = Math.min(px(576), height * 0.72, (width - 2 * space[8]) / 2 - space[12])
  // The page's two halves, as laid out below: where the seekbar is, for a line behind it.
  const page = Math.min(px(1152), width)
  const half = (page - 2 * space[8] - space[12]) / 2
  const handle = useSharedValue(0)
  const below = useRef<ScrollViewInstance>(null)
  const onHandle = useCallback((fraction: number) => void (handle.value = fraction), [handle])
  const Frame = view.Frame ?? BASE.view.Frame!
  const openLink = (open: () => void) => () => (close(), open())
  const names = (
    <View>
      <Text accessibilityRole="header" style={[type.headline, { color: colors.foreground }]}>
        {title}
      </Text>
      <View style={{ marginTop: space[1] }}>
        <Names links={props.links?.map((l) => ({ ...l, onOpen: openLink(l.onOpen) }))} subtitle={props.subtitle} style={[type.bodyLg, { color: colors.muted }]} />
      </View>
    </View>
  )
  const bar = props.error ? (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] }}>
      {props.error}
    </View>
  ) : (
    <View style={middle ? undefined : { gap: space[1], paddingVertical: space[2] }}>
      <Scrubber position={position} duration={duration} buffered={props.buffered} pending={null} onSeek={props.onSeek} onHandle={view.Line ? onHandle : undefined} glide={props.songKey == null ? undefined : { place: 'full', song: props.songKey }} />
      <View style={[{ flexDirection: 'row', justifyContent: 'space-between' }, middle && { position: 'absolute', top: '100%', left: 0, right: 0 }]}>
        <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(position)}</Text>
        <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(duration)}</Text>
      </View>
    </View>
  )
  const controls = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <IconButton label="Previous track" icon={SkipBack} fill size={px(48)} iconSize={px(24)} disabled={!props.onPrevious} onPress={() => props.onPrevious?.()} />
        <PlayButton title={title} paused={paused} loading={props.loading} disabled={!!props.error} size={px(64)} iconSize={px(28)} autoFocus onPress={props.onToggle} />
        <IconButton label="Next track" icon={SkipForward} fill size={px(48)} iconSize={px(24)} disabled={!props.onNext} onPress={() => props.onNext?.()} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[1] }}>
        {/* The web's order: the queue's buttons, Your other apps and Play on…, then the song's own. */}
        <QueueButtons />
        <OtherAppsButton onPress={() => (close(), router.push('/apps'))} />
        {props.actions}
        <SleepButton onPress={() => setSleepMenu(true)} />
        {props.itemId != null && <IconButton label="Lyrics" icon={MicVocal} active={panel === 'lyrics'} onPress={() => toggle('lyrics')} />}
        {props.detail && <IconButton label="About this song" icon={Info} active={panel === 'details'} onPress={() => toggle('details')} />}
      </View>
      {panel === 'details' && props.detail && (
        // Under a bar in the middle there's less room: two columns. Long, it still scrolls to its end by itself: nothing in it takes the focus, which would.
        <View onLayout={() => below.current?.scrollToEnd()} style={[{ gap: space[3], borderRadius: radius.xl, backgroundColor: withAlpha(flatten(theme.surface, theme.background), 0.7), padding: space[4] }, middle && { flexDirection: 'row', flexWrap: 'wrap' }]}>
          <SongFacts item={props.detail} converted={props.converted} choice={props.equalizer} curve={props.curve} style={middle && { width: '48%' }} />
        </View>
      )}
    </>
  )
  return (
    <Animated.View entering={SlideInDown.duration(500).easing(Easing.bezier(0.32, 0.72, 0, 1))} exiting={SlideOutDown.duration(300).easing(Easing.bezier(0.32, 0.72, 0, 1))} style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]}>
      <OwnColors theme={theme}>
      {/* Around it all: the cover's place is measured from it. */}
      <View ref={screen} style={StyleSheet.absoluteFill}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {view.Scene ? centre && <view.Scene {...stage} middle={centre} size={cover} /> : <Backdrop poster={poster} smoke={<Smoke playing={!paused} />} />}
      </View>
      {view.Line && !props.error && <view.Line y={height / 2} join={(width - page) / 2 + space[8] + half + space[12]} width={half} handle={handle} playing={!paused} taken={panel === 'lyrics' && props.itemId != null} />}
      <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight accessibilityLabel={title} style={{ flex: 1, width: '100%', maxWidth: px(1152), alignSelf: 'center', paddingHorizontal: space[8], paddingTop: middle ? 0 : space[3], paddingBottom: middle ? 0 : space[6] }}>
        {/* A seekbar in the very middle has this row out of its way. */}
        <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }, middle && { position: 'absolute', zIndex: 1, top: space[3], left: space[8], right: space[8] }]}>
          <IconButton label="Close the player" icon={ChevronDown} iconSize={px(24)} onPress={close} />
          <Text style={[type.label, { fontWeight: '500', letterSpacing: 0.025 * px(12), textTransform: 'uppercase', color: colors.muted }]}>Now playing</Text>
          <Button small ghost label="Stop" accessibilityLabel={props.closeLabel} icon={<Square size={px(14)} color={colors.foreground} fill={colors.foreground} />} onPress={() => (close(), props.onClose())} />
        </View>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[12], paddingVertical: middle ? 0 : space[6] }}>
          <View ref={side} onLayout={place} style={{ flex: 1, alignItems: 'center' }}>
            {panel === 'lyrics' && props.itemId != null ? (
              // The lyrics take the cover's place and its square while open (web NowPlaying).
              <View style={{ width: cover, height: cover, justifyContent: 'center', borderRadius: radius.xl, backgroundColor: withAlpha(flatten(theme.surface, theme.background), 0.7), padding: space[3] }}>
                {lyrics ? (
                  <LyricsPanel lyrics={lyrics} position={position} height={cover - 2 * space[3]} onSeek={props.onSeek} />
                ) : (
                  <Text accessibilityLiveRegion="polite" style={[type.bodyLg, { color: colors.muted, textAlign: 'center' }]}>
                    {lyricsNote(lyricsStatus)}
                  </Text>
                )}
              </View>
            ) : Queue && state ? (
              // The choice has its own strip under the list, clear of the songs (web NowPlaying).
              <View style={{ width: cover, height: cover, overflow: 'hidden', borderRadius: radius.xl, backgroundColor: withAlpha(flatten(theme.surface, theme.background), 0.7), paddingTop: space[2] }}>
                <Queue items={state.items} index={state.index} height={cover - space[2] - px(56)} paused={paused} onToggle={props.onToggle} />
                <AnimationButton onPress={() => setAnimationMenu(true)} />
              </View>
            ) : (
              <View style={{ width: cover, height: cover }}>
                {!view.empty && (
                  <Frame sound={front.view.Frame ? stage.sound : null} playing={!paused}>
                    <View style={front === BASE && { borderRadius: radius.xl, boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
                      <CoverChange poster={poster} by={view.Cover} stage={stage} onFail={onFail} size={cover} />
                    </View>
                  </Frame>
                )}
                <AnimationButton onPress={() => setAnimationMenu(true)} />
                {front.options?.filter(({ needsSound }) => !needsSound || stage.sound).map((option) => <OptionToggle key={option.key} option={option} />)}
              </View>
            )}
          </View>
          {middle ? (
            // As much above the seekbar as below; what doesn't fit below scrolls, the bar doesn't move for it.
            <View style={{ flex: 1, alignSelf: 'stretch' }}>
              <View style={{ flex: 1, justifyContent: 'flex-end' }}>
                <View style={{ marginBottom: space[3] }}>{names}</View>
              </View>
              {bar}
              {/* No margin of its own: it would weigh on the halves, and move the bar. */}
              <View style={{ flex: 1 }}>
                <ScrollView ref={below} style={{ flex: 1, marginHorizontal: -RING, marginTop: px(36) - RING }} contentContainerStyle={{ gap: space[5], paddingHorizontal: RING, paddingTop: RING, paddingBottom: space[6] }}>
                  {controls}
                </ScrollView>
              </View>
            </View>
          ) : (
            <ScrollView style={{ flex: 1, marginHorizontal: -RING }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: space[5], paddingHorizontal: RING }}>
              {names}
              {bar}
              {controls}
            </ScrollView>
          )}
        </View>
      </TVFocusGuideView>
      {sleepMenu && <SleepMenu onClose={() => setSleepMenu(false)} />}
      {animationMenu && <AnimationMenu onClose={() => setAnimationMenu(false)} />}
      </View>
      </OwnColors>
    </Animated.View>
  )
}

/** How long a new cover may take to load before it slides in all the same. */
const WAIT_MS = 800

/**
 * The cover drawn, the one it replaced and which way the queue went; and the covers either side, to
 * load ahead, unseen. A new cover waits until it has loaded (`arrived`), or a moment at most: what
 * slides in is the picture, not its placeholder, even skipping faster than covers load.
 */
function useCoverChange(poster?: string | null) {
  const [now, setNow] = useState<{ poster?: string | null; from?: { poster?: string | null }; way: number }>({ poster, way: 0 })
  const [there, setThere] = useState<ReadonlySet<string>>(new Set())
  const [late, setLate] = useState<string | null>(null)
  const waiting = now.poster !== poster
  if (waiting && (!poster || there.has(poster) || late === poster)) setNow({ poster, from: { poster: now.poster }, way: queue.get()?.back ? -1 : 1 })
  useEffect(() => {
    if (!waiting || !poster) return
    const timer = setTimeout(() => setLate(poster), WAIT_MS)
    return () => (clearTimeout(timer), setLate(null))
  }, [waiting, poster])
  const arrived = (path: string) => setThere((was) => (was.has(path) ? was : new Set(was).add(path)))
  const { key: server } = useSession()
  const state = queue.use()
  const near = state ? [previousIndex(state), nextIndex(state)].flatMap((at) => (at == null ? [] : (state.items[at] ?? []))) : []
  const ahead = [...new Set([poster, ...near.filter((entry) => entry.server === server).map(entryPoster)])].filter((path): path is string => !!path && path !== now.poster)
  return { now, ahead, arrived }
}

/** The cover blurred behind everything; at a new song it slides and fades as the covers do, further and a little longer. */
function Backdrop({ poster, smoke }: { poster?: string | null; /** Behind music without a cover. */ smoke: ReactNode }) {
  const { now, ahead, arrived } = useCoverChange(poster)
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {ahead.map((path) => (
        <BlurredCover key={path} poster={path} style={{ opacity: 0 }} onLoad={() => arrived(path)} />
      ))}
      {now.from && (
        <Sliding key={`from ${now.from.poster} ${now.poster}`} to={-now.way} by={px(100)} duration={motion.artwork} style={StyleSheet.absoluteFill}>
          {now.from.poster ? <BlurredCover poster={now.from.poster} style={{ opacity: 0.35 }} /> : smoke}
        </Sliding>
      )}
      <Sliding key={`${now.poster}`} from={now.way} by={px(100)} duration={motion.artwork} style={StyleSheet.absoluteFill}>
        {now.poster ? <BlurredCover poster={now.poster} style={{ opacity: 0.35 }} /> : smoke}
      </Sliding>
    </View>
  )
}

/** Wider than the screen by more than the slide on each side: an edge never shows. */
function BlurredCover({ poster, style, onLoad }: { poster?: string | null; style?: { opacity: number }; onLoad?: () => void }) {
  if (!poster) return null
  return <AuthImage path={poster} width={96} blurRadius={64} transition={motion.base} onLoad={onLoad} style={[{ position: 'absolute', top: -px(90), bottom: -px(90), left: -px(160), right: -px(160) }, style]} />
}

/**
 * The cover, and at a new song the one before leaving under it (web `cover-in`/`cover-out`): a short
 * slide the way the queue goes, with a fade. The same picture (the next song of an album) stays still.
 */
function CoverChange({ poster, by, stage, onFail, size }: { poster: string | null; /** What draws each cover, if not as it is. */ by?: ComponentType<CoverProps>; stage: Stage; onFail: (path: string) => void; size: number }) {
  const { now, ahead, arrived } = useCoverChange(poster)
  const drawn = (poster: string | null | undefined, onFail?: () => void) => {
    const picture = poster ? (rounded: number) => <Cover poster={poster} size={size} rounded={rounded} onFail={onFail} /> : null
    const By = by ?? (picture ? undefined : MISSING.view.Cover!)
    return By ? <By {...stage} size={size} picture={picture} /> : picture!(radius.xl)
  }
  return (
    <View style={{ width: size, height: size }}>
      {ahead.map((path) => (
        <AuthImage key={path} path={path} width={size} onLoad={() => arrived(path)} onFail={() => onFail(path)} style={{ position: 'absolute', width: size, height: size, opacity: 0 }} />
      ))}
      {now.from && (
        <Sliding key={`from ${now.from.poster} ${now.poster}`} to={-now.way} by={px(20)} duration={motion.cover}>
          {drawn(now.from.poster)}
        </Sliding>
      )}
      <Sliding key={`${now.poster}`} from={now.way} by={px(20)} duration={motion.cover}>
        {drawn(now.poster, () => onFail(now.poster!))}
      </Sliding>
    </View>
  )
}

/** What comes `from` a side (1: the right, -1: the left, 0: already there) or leaves `to` one, over the distance `by`, with a fade. */
function Sliding({ from, to, by, duration, style: box, children }: { from?: number; to?: number; by: number; duration: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  // How far it is from its place: 0 in it, 1 gone. Still under Reduce Motion: withTiming then jumps to its end.
  const away = useSharedValue(from ? 1 : 0)
  useEffect(() => {
    away.value = withTiming(to ? 1 : 0, { duration, easing: Easing.bezier(0.2, 0.8, 0.2, 1) })
  }, [away, to, duration])
  const way = (from || to || 0) * by
  const style = useAnimatedStyle(() => ({ opacity: 1 - away.value, transform: [{ translateX: way * away.value }] }))
  return (
    <Animated.View style={[{ position: 'absolute' }, box, style]}>
      {children}
    </Animated.View>
  )
}

/** What shows in the cover's square (web AnimationMenu): a pill at its bottom left, OK opens the choices. */
function AnimationButton({ onPress }: { onPress: () => void }) {
  const { label } = visualizerOf(coverAnimation.use())
  return (
    <Focusable accessibilityRole="button" accessibilityLabel={`Animation: ${label}`} radius={9999} onPress={onPress} style={{ position: 'absolute', left: space[3], bottom: space[3] }}>
      {({ focused }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], borderRadius: 9999, backgroundColor: 'rgba(0,0,0,0.55)', paddingVertical: space[1.5], paddingLeft: space[3], paddingRight: space[2.5], opacity: focused ? 1 : 0.45 }}>
          <Text style={[type.bodySm, { color: '#fff' }]}>{label}</Text>
          <ChevronUp size={px(16)} color="#fff" />
        </View>
      )}
    </Focusable>
  )
}

function AnimationMenu({ onClose }: { onClose: () => void }) {
  const chosen = visualizerOf(coverAnimation.use()).id
  return <Menu label="Animation" choices={visualizers.map(({ id, label }) => ({ label, icon: id === chosen ? Check : undefined, onSelect: () => (setCoverAnimation(id), onClose()) }))} />
}

/** An option of what's on screen (web OptionSwitch): a pill at its bottom right with its icon and the switch, OK toggles it. */
function OptionToggle({ option }: { option: Option }) {
  const { label, icon: Icon } = option
  const { use, set: onChange } = optionOf(option)
  const on = use()
  return (
    <Focusable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      radius={9999}
      onPress={() => onChange(!on)}
      style={{ position: 'absolute', right: space[3], bottom: space[3] }}
    >
      {({ focused }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], borderRadius: 9999, backgroundColor: 'rgba(0,0,0,0.55)', paddingVertical: space[1.5], paddingLeft: space[2.5], paddingRight: space[1.5], opacity: focused ? 1 : 0.45 }}>
          <Icon size={px(16)} color="#fff" />
          <Switch on={on} />
        </View>
      )}
    </Focusable>
  )
}

/** The sleep timer's button: the moon, and what's left once set. */
function SleepButton({ onPress }: { onPress: () => void }) {
  const sleep = sleepTimer.use()
  // The minutes left, kept current while a timed stop waits.
  const [, tick] = useState(0)
  useEffect(() => {
    if (!sleep || !('at' in sleep)) return
    const timer = setInterval(() => tick((n) => n + 1), 10_000)
    return () => clearInterval(timer)
  }, [sleep])
  const label = sleepLabel(sleep)
  return <IconButton label={sleep ? `Sleep timer: ${label}` : label} icon={Moon} active={!!sleep} text={sleep ? label : undefined} onPress={onPress} />
}

/** The sleep timer's choices (web SleepMenu): stop in a while, or after this song or album; Turn off once set. */
function SleepMenu({ onClose }: { onClose: () => void }) {
  const sleep = sleepTimer.use()
  const pick = (value: Parameters<typeof sleepTimer.set>[0]) => () => (sleepTimer.set(value), onClose())
  const choices = [
    ...SLEEP_MINUTES.map((minutes) => ({ label: `In ${minutes} minutes`, onSelect: pick(sleepIn(minutes)) })),
    { label: 'At the end of this song', onSelect: pick({ end: 'song' }) },
    { label: 'At the end of this album', onSelect: pick({ end: 'album' }) },
    ...(sleep ? [{ label: 'Turn off', onSelect: pick(null), group: true }] : []),
  ]
  return <Menu label="Sleep timer" choices={choices} />
}

/** A short list of choices over the player, the first focused. */
function Menu({ label, choices }: { label: string; choices: { label: string; icon?: LucideIcon; onSelect: () => void; group?: boolean }[] }) {
  const theme = useTheme()
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight accessibilityLabel={label} style={{ width: px(240), borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat, padding: space[1] }}>
        {choices.map((choice, i) => (
          <Fragment key={choice.label}>
            {choice.group && <View style={{ height: 1, marginHorizontal: -space[1], marginVertical: space[1], backgroundColor: theme.border }} />}
            <MenuItem label={choice.label} icon={choice.icon} first={i === 0} onPress={choice.onSelect} />
          </Fragment>
        ))}
      </TVFocusGuideView>
    </View>
  )
}

const heading = [type.label, { fontWeight: '500' as const, letterSpacing: 0.025 * px(12), textTransform: 'uppercase' as const, color: colors.muted }]

/** A curve drawn small (web CurveMiniature): the preamp, then the ten bands, up or down from the middle line. */
function CurveMiniature({ curve }: { curve: Curve }) {
  return (
    <View aria-hidden style={{ height: px(48), flexDirection: 'row', alignItems: 'stretch', gap: px(4) }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: px(24), height: 1, backgroundColor: colors.border }} />
      {[curve.preamp, ...curve.bands].map((gain, i) => (
        <View key={i} style={{ width: px(6), borderRadius: radius.sm, backgroundColor: colors.foreground10, marginRight: i === 0 ? px(6) : 0 }}>
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              borderRadius: radius.sm,
              backgroundColor: i === 0 ? colors.muted : colors.accent,
              height: Math.max(2, (Math.abs(gain) / MAX_GAIN) * px(24)),
              ...(gain >= 0 ? { bottom: px(24) } : { top: px(24) }),
            }}
          />
        </View>
      ))}
    </View>
  )
}

/** The song's facts (web SongFacts, bare): genres, sound, the equalizer, how often it was played. */
function SongFacts({ item, converted, choice, curve, style }: { item: Schemas['ItemDetail']; converted: boolean; choice: Choice | null; curve: Curve | null; /** Each fact's. */ style?: StyleProp<ViewStyle> }) {
  const genres = item.genres ?? []
  const why = choice && { off: '', style: `from your style “${choice.style}”`, genre: 'the genre preset', all: 'for all music' }[choice.why]
  const quality = [audioFormat(item.audio_codec), audioDetails(item.bitrate, item.sample_rate, item.audio_channels)].filter(Boolean).join(' · ')
  const text = [type.bodySm, { color: colors.foreground }]
  const muted = [type.bodySm, { color: colors.muted }]
  return (
    <>
      <View style={[{ gap: space[0.5] }, style]}>
        <Text style={heading}>Genres</Text>
        <Text style={text}>{genres.length ? genres.join(' · ') : 'No genre yet'}</Text>
      </View>
      <View style={[{ gap: space[0.5] }, style]}>
        <Text style={heading}>Sound</Text>
        {quality ? <Text style={text}>{quality}</Text> : null}
        <Text style={muted}>{converted ? 'Converted for this device' : 'The original file'}</Text>
      </View>
      <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }, style]}>
        <View style={{ gap: space[0.5], flexShrink: 1 }}>
          <Text style={heading}>Equalizer</Text>
          <Text style={text}>{!choice || choice.why === 'off' ? 'Off' : `${choice.name}, ${why}`}</Text>
        </View>
        {choice && choice.why !== 'off' && curve && <CurveMiniature curve={curve} />}
      </View>
      <Text style={[muted, style as StyleProp<TextStyle>]}>{item.play_count > 0 ? `Played ${item.play_count === 1 ? 'once' : `${item.play_count} times`}${item.last_played_at ? ` · last ${timeAgo(item.last_played_at)}` : ''}` : 'First time'}</Text>
    </>
  )
}

/**
 * The words (web LyricsPanel): synced lines light up as they're sung and stay in view; OK on one
 * plays from there. Plain lyrics just scroll.
 */
function LyricsPanel({ lyrics, position, height, onSeek }: { lyrics: Lyrics; position: number; height: number; onSeek: (seconds: number) => void }) {
  const lines = lyrics.synced ?? []
  const now = currentLine(lines, position * 1000)
  const list = useRef<ScrollViewInstance>(null)
  const tops = useRef<number[]>([])
  const [box, setBox] = useState(0)
  useEffect(() => {
    const top = tops.current[now]
    if (top != null) list.current?.scrollTo({ y: Math.max(0, top - box / 2 + px(24)), animated: true })
  }, [now, box])
  if (!lines.length)
    return (
      <ScrollView style={{ height, flexGrow: 0 }}>
        <Focusable ring={false} accessibilityLabel="Lyrics" onPress={() => {}}>
          <Text style={[type.body, { lineHeight: px(26), color: colors.foreground }]}>{lyrics.plain}</Text>
        </Focusable>
      </ScrollView>
    )
  return (
    <ScrollView ref={list} accessibilityLabel="Lyrics" style={{ height, flexGrow: 0, marginHorizontal: -RING }} contentContainerStyle={{ padding: RING }} onLayout={(e) => setBox(e.nativeEvent.layout.height)}>
      {lines.map((line, index) => (
        <View key={`${line.at_ms}-${index}`} onLayout={(e) => void (tops.current[index] = e.nativeEvent.layout.y)}>
          <Focusable accessibilityRole="button" accessibilityLabel={line.text || 'Instrumental'} accessibilityState={{ selected: index === now }} radius={radius.md} onPress={() => onSeek(line.at_ms / 1000)} style={{ minHeight: px(36), paddingHorizontal: space[2], paddingVertical: space[1.5] }}>
            {({ focused }) => <Text style={[type.bodyLg, { fontWeight: '500', color: index === now || focused ? colors.foreground : withAlpha(colors.muted, 0.7) }]}>{line.text}</Text>}
          </Focusable>
        </View>
      ))}
    </ScrollView>
  )
}
