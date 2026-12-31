import type { Schemas } from '@lithium/api-client'
import { type Beat, type Cage, cageAt, createBeatFinder, driftStart, lightAt, lightPush, LITHIUM_MARK, markSize, smokeColors, stepCage, unwrap } from '@lithium/core'
import { Image } from 'expo-image'
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, measure, type SharedValue, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { AuthImage } from '@/components/AuthImage'
import { hearBass, logoReacts, songDrums } from '@/lib/membrane'
import { useSession } from '@/lib/session'

/** The drums of the song playing, and what to add to `Date.now()` (s) to be on their clock. */
interface Drums {
  beat: SharedValue<Beat | null>
  ahead: SharedValue<number>
}
/**
 * "React to the music" (web `listen`): the drums of the song playing (`url`), for the UI thread, while
 * `on`; null without any known. The song is read ahead for them; where it can't be, they're learned as it plays.
 */
function useBeat(on: boolean, song: string, url: string | null): Drums {
  const beat = useSharedValue<Beat | null>(null)
  const ahead = useSharedValue(0)
  useEffect(() => {
    if (!on) return
    const finder = createBeatFinder()
    let said: Beat | null = null
    /** The song's own, once read; null: it can't be. */
    let drums: Beat | null | undefined
    let live = true
    void (url ? songDrums(url) : Promise.resolve(null)).then((read) => live && (drums = read))
    const stop = hearBass((level, place) => {
      const now = Date.now() / 1000
      if (drums) {
        // Said about 60 times a second, now and then late: smoothed, but for a jump in the song.
        const off = place - now
        ahead.value = said !== drums || Math.abs(off - ahead.value) > 0.1 ? off : ahead.value + (off - ahead.value) * 0.05
        if (said !== drums) beat.value = said = drums
        return
      }
      if (drums === undefined) return
      finder.hear(level, now)
      const heard = finder.beat()
      if (heard !== said) beat.value = said = heard
    })
    return () => {
      live = false
      stop()
      beat.value = null
      ahead.value = 0
    }
  }, [on, song, url, beat, ahead])
  return useMemo(() => ({ beat, ahead }), [beat, ahead])
}

/** The mark in its cage (core `stepCage`), `start` seconds into its drift at first, kept on the UI thread: it moves only while `playing`, thrown at a wall by every drum known. */
function useCage(start: number, playing: boolean, { beat, ahead }: Drums): SharedValue<Cage> {
  const cage = useSharedValue(cageAt(start))
  const before = useSharedValue(0)
  const clock = useFrameCallback((frame) => {
    const dt = Math.min((frame.timeSincePreviousFrame ?? 0) / 1000, 0.1)
    const now = Date.now() / 1000 + ahead.value
    // A jump in the song: on to its next drum from there.
    const jumped = Math.abs(now - before.value) > 0.3
    before.value = now
    cage.value = stepCage(jumped ? { ...cage.value, from: -1 } : cage.value, beat.value, now, dt)
  }, false)
  useEffect(() => {
    clock.setActive(playing)
    return () => clock.setActive(false)
  }, [clock, playing])
  return cage
}

/** Seconds since the start of something, kept on the UI thread: it goes on only while `playing`. */
function useClock(from: number, playing: boolean): SharedValue<number> {
  const at = useSharedValue(from)
  const clock = useFrameCallback((frame) => {
    at.value += (frame.timeSincePreviousFrame ?? 0) / 1000
  }, false)
  useEffect(() => {
    clock.setActive(playing)
    return () => clock.setActive(false)
  }, [clock, playing])
  return at
}

/** A flash in the smoke: where the mark hit a wall (on the screen), the way it was going (length 1), its speed (a second), how long it lasts (s) and what the drum gives it (core `lightPush`), and how far it is (0 to 1: over). */
interface Flash {
  at: SharedValue<{ x: number; y: number; dx: number; dy: number; speed: number; life: number; bright: number; rise: number; size: number }>
  done: SharedValue<number>
}
/** The lights, each used in its `turn`: on the drums, several fade at once. */
export type Flashes = { all: Flash[]; turn: SharedValue<number>; last: SharedValue<number> }
function useFlash(): Flash {
  const at = useSharedValue({ x: 0, y: 0, dx: 0, dy: 0, speed: 0, life: 1, bright: 1, rise: 0.1, size: 1 })
  const done = useSharedValue(1)
  return useMemo(() => ({ at, done }), [at, done])
}
export function useFlashes(): Flashes {
  const [a, b, c, d, e, f, g, h] = [useFlash(), useFlash(), useFlash(), useFlash(), useFlash(), useFlash(), useFlash(), useFlash()]
  const turn = useSharedValue(0)
  const last = useSharedValue(0)
  return useMemo(() => ({ all: [a, b, c, d, e, f, g, h], turn, last }), [a, b, c, d, e, f, g, h, turn, last])
}

/** Each server's own logo, as it was last seen: shown at once the next time. */
const logos = new Map<string, Schemas['PlayerLogo'] | null>()
/** The logo the server has for music without a cover; null: Lithium's. Undefined until known. */
export function usePlayerLogo() {
  const { api, key } = useSession()
  const id = key ?? ''
  const [, redraw] = useState(0)
  useEffect(() => {
    let live = true
    unwrap(api.GET('/api/v1/player/logo'))
      // An older server, or one that can't be reached: what it had, else Lithium's.
      .then((logo) => logo ?? null, () => logos.get(id) ?? null)
      .then((logo) => (logos.set(id, logo), live && redraw((n) => n + 1)))
    return () => void (live = false)
  }, [api, id])
  return logos.get(id)
}

/** The Lithium mark, or the server's own logo (web useMark), how much of a square it takes, and its colours if it's the server's. */
export function useMark() {
  const logo = usePlayerLogo()
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const picture = (width: number) =>
    own ? (
      <AuthImage path={own.url} width={width} onFail={() => setBroken(own.url)} style={StyleSheet.absoluteFill} />
    ) : (
      logo !== undefined && <Image source={require('../../../assets/images/no-cover-mark.webp')} style={StyleSheet.absoluteFill} contentFit="fill" />
    )
  return { ...markSize(own ?? LITHIUM_MARK), picture, colors: own?.colors }
}

/**
 * In a missing cover's place (web CagedMark): the Lithium mark, or the server's own logo, held in its square
 * as in a cage, moving while `playing`, seen through to the smoke; `flashes` tells it where a wall is hit. Under Reduce Motion it rests in the middle.
 */
export function CagedMark({ start, size, playing, position, hearable, url, flashes }: { start: string; size: number; playing: boolean; position: number; /** Its bass can be heard: "React to the music" throws the mark at the walls on the drums. */ hearable: boolean; /** The song's file. */ url: string | null; flashes: Flashes }) {
  const still = useReducedMotion()
  // Where it starts, once: from then on its clock keeps the time.
  const [from] = useState(() => driftStart(start) + position)
  const drums = useBeat(logoReacts.use() && hearable && playing && !still, start, url)
  const cage = useCage(from, playing && !still, drums)
  const { across, down, picture } = useMark()
  const box = { width: size * across, height: size * down }
  // Half of the room it has: from the middle to a wall.
  const room = { x: (size - box.width) / 2, y: (size - box.height) / 2 }
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: room.x * (1 + (still ? 0 : cage.value.x)) }, { translateY: room.y * (1 + (still ? 0 : cage.value.y)) }] }))
  const screen = useAnimatedRef<View>()
  useAnimatedReaction(
    () => cage.value.hits,
    (hits, was) => {
      if (was === null || hits === was) return
      const box = measure(screen)
      if (!box) return
      const { x, y, way, drum } = cage.value
      const point = (place: number, half: number) => size / 2 + place * (Math.abs(place) === 1 ? size / 2 : half)
      const [goX, goY] = [way.x * room.x, way.y * room.y]
      const speed = Math.hypot(goX, goY) || 1
      // Quick drums: three full lights a second at most, more could harm people sensitive to flashes. A soft one for those between.
      const time = Date.now()
      const power = time - flashes.last.value < 334 ? 0 : drum.power
      if (power) flashes.last.value = time
      const flash = flashes.all[flashes.turn.value++ % flashes.all.length]!
      const push = lightPush({ ...drum, power })
      const life = 2.4 * push.time
      flash.at.value = { x: box.pageX + point(x, room.x), y: box.pageY + point(y, room.y), dx: goX / speed, dy: goY / speed, speed, life, bright: push.bright, rise: push.rise, size: push.size }
      flash.done.value = 0
      flash.done.value = withTiming(1, { duration: life * 1000, easing: Easing.linear })
    },
  )
  return (
    <View ref={screen} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Animated.View style={[{ position: 'absolute', ...box }, moving]}>
        {picture(box.width)}
      </Animated.View>
    </View>
  )
}

/** A soft light leaving the point hit (web `.smoke-flash`). */
function FlashLight({ flash, color }: { flash: Flash; color: string }) {
  const size = useWindowDimensions().width
  const style = useAnimatedStyle(() => {
    const { x, y, dx, dy, speed, life, bright, rise, size: large } = flash.at.value
    // It goes on the way the mark was going and as fast, slowing down, as it swells and fades.
    const done = flash.done.value
    const far = lightAt(speed, life, 0.8 * size, done * life)
    return { opacity: 0.09 * bright * Math.min(1, done / rise) * (1 - done) ** 1.5, transform: [{ translateX: x - size / 2 + dx * far }, { translateY: y - size / 2 + dy * far }, { scale: large * (0.95 + 0.35 * done) }] }
  })
  // Light adds up: it glows over the smoke, and where two meet.
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: size, height: size, mixBlendMode: 'plus-lighter' }, style]}>
      <Image source={require('../../../assets/images/no-cover-glow.webp')} tintColor={color} style={StyleSheet.absoluteFill} contentFit="fill" />
    </Animated.View>
  )
}

/**
 * Behind music without a cover (web Smoke): soft smoke in the logo's colours, two still pictures sliding
 * over each other while `playing`, with a flash from each point the mark hits.
 */
export function Smoke({ playing, flashes }: { playing: boolean; flashes: Flashes }) {
  const still = useReducedMotion()
  const at = useClock(0, playing && !still)
  const colors = smokeColors(usePlayerLogo()?.colors)
  const body = useAnimatedStyle(() => {
    const way = Math.cos((at.value / 47) * Math.PI)
    return { transform: [{ translateX: `${-9 * way}%` }, { translateY: `${7 * way}%` }, { scale: 1.125 - 0.075 * way }] }
  })
  const light = useAnimatedStyle(() => {
    const way = Math.cos((at.value / 31) * Math.PI)
    return { transform: [{ translateX: `${11 * way}%` }, { translateY: `${9 * way}%` }, { scale: 1.075 + 0.075 * way }] }
  })
  const layer = { position: 'absolute', top: '-25%', bottom: '-25%', left: '-25%', right: '-25%' } as const
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', isolation: 'isolate', backgroundColor: colors.ground }]}>
      <Animated.View style={[layer, body]}>
        <Image source={require('../../../assets/images/no-cover-smoke.webp')} tintColor={colors.smoke} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      <Animated.View style={[layer, light]}>
        <Image source={require('../../../assets/images/no-cover-light.webp')} tintColor={colors.light} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      {flashes.all.map((flash, n) => (
        <FlashLight key={n} flash={flash} color={colors.light} />
      ))}
    </View>
  )
}
