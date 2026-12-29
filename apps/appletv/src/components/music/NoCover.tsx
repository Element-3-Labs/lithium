import type { Schemas } from '@lithium/api-client'
import { type Beat, BOUNCE, type Bounce, bounceAt, bounceStart, bounceToBeat, createBeatFinder, lightAt, lightPush, LITHIUM_MARK, markSize, smokeColors, unwrap, USUAL } from '@lithium/core'
import { Image } from 'expo-image'
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, measure, type SharedValue, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { AuthImage } from '@/components/AuthImage'
import { hearBass, membrane, songDrums } from '@/lib/membrane'
import { useSession } from '@/lib/session'

/** The drums of the song playing, and what to add to `Date.now()` (s) to be on their clock. */
interface Drums {
  beat: SharedValue<Beat | null>
  ahead: SharedValue<number>
}
/**
 * "React to the music" (web useBeat): the drums of the song playing (`url`), for the UI thread, while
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

/** Seconds into the mark's path, how fast it came to the last side and how hard that drum hit (core `Bounce`), kept on the UI thread: it goes on only while `playing`, touching a side at every drum known. */
function useMarkClock(start: number, playing: boolean, { beat, ahead }: Drums): { at: SharedValue<number>; hit: SharedValue<Pick<Bounce, 'pace' | 'power' | 'snare'>> } {
  const at = useSharedValue(start)
  const hit = useSharedValue<Pick<Bounce, 'pace' | 'power' | 'snare'>>({ pace: 1, power: USUAL, snare: null })
  const from = useSharedValue(-1)
  const aim = useSharedValue(0)
  const before = useSharedValue(0)
  const clock = useFrameCallback((frame) => {
    const dt = Math.min((frame.timeSincePreviousFrame ?? 0) / 1000, 0.1)
    // No longer known: it still ends the way it's on, then goes at its own speed.
    if (!beat.value && !aim.value) {
      from.value = -1
      if (hit.value.pace !== 1) hit.value = { pace: 1, power: USUAL, snare: null }
      at.value += dt
      return
    }
    const now = Date.now() / 1000 + ahead.value
    // A jump in the song: on to its next drum from there.
    if (Math.abs(now - before.value) > 0.3) from.value = -1
    before.value = now
    const then = bounceToBeat({ path: at.value, from: from.value, aim: aim.value, ...hit.value }, beat.value ?? { bar: Infinity, kicks: [] }, now, dt)
    if (then.pace !== hit.value.pace || then.power !== hit.value.power || then.snare !== hit.value.snare) hit.value = { pace: then.pace, power: then.power, snare: then.snare }
    // A hair past the side it's on: its turn has begun.
    at.value = then.aim !== aim.value && aim.value ? then.path + 1e-5 : then.path
    from.value = then.from
    aim.value = then.aim
  }, false)
  useEffect(() => {
    clock.setActive(playing)
    return () => clock.setActive(false)
  }, [clock, playing])
  return useMemo(() => ({ at, hit }), [at, hit])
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

/** A flash in the smoke: where the mark touched a side (on the screen), the way it was going (length 1), whether in a corner, its speed (a second), how long it lasts (s) and what the hit gives it (core `lightPush`), and how far it is (0 to 1: over). */
interface Flash {
  at: SharedValue<{ x: number; y: number; dx: number; dy: number; corner: boolean; speed: number; life: number; bright: number; rise: number; size: number }>
  done: SharedValue<number>
}
/** The lights, each used in its `turn`: on the drums, several fade at once. */
export type Flashes = { all: Flash[]; turn: SharedValue<number>; last: SharedValue<number> }
function useFlash(): Flash {
  const at = useSharedValue({ x: 0, y: 0, dx: 0, dy: 0, corner: false, speed: 0, life: 1, bright: 1, rise: 0.1, size: 1 })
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

/**
 * In a missing cover's place (web BouncingMark): the Lithium mark, or the server's own logo, bounces
 * in its square while `playing`, seen through to the smoke; `flashes` tells it where a side is touched. Under Reduce Motion it rests in the middle.
 */
export function BouncingMark({ start, size, playing, position, hearable, url, flashes }: { start: string; size: number; playing: boolean; position: number; /** Its bass can be heard: "React to the music" makes it bounce on the drums. */ hearable: boolean; /** The song's file. */ url: string | null; flashes: Flashes }) {
  const still = useReducedMotion()
  // Where it starts, once: from then on its clock keeps the time.
  const [from] = useState(() => bounceStart(start) + position)
  const drums = useBeat(membrane.use() && hearable && playing && !still, start, url)
  const { at, hit } = useMarkClock(from, playing && !still, drums)
  const logo = usePlayerLogo()
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const { across, down } = markSize(own ?? LITHIUM_MARK)
  const box = { width: size * across, height: size * down }
  const room = { x: size - box.width, y: size - box.height }
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: room.x * (still ? 0.5 : bounceAt(at.value, BOUNCE.x)) }, { translateY: room.y * (still ? 0.5 : bounceAt(at.value, BOUNCE.y)) }] }))
  const screen = useAnimatedRef<View>()
  // How many times it touched a side, across and down: one more is a hit.
  useAnimatedReaction(
    () => ({ x: Math.floor(at.value / BOUNCE.x), y: Math.floor(at.value / BOUNCE.y) }),
    (now, was) => {
      if (!was || (now.x === was.x && now.y === was.y)) return
      const box = measure(screen)
      if (!box) return
      const [x, y] = [bounceAt(at.value, BOUNCE.x), bounceAt(at.value, BOUNCE.y)]
      const corner = at.value % BOUNCE.corner < 0.1
      // Its even turns go right or down; the turn before the hit is the way it was going.
      const turnX = now.x !== was.x ? was.x : now.x
      const turnY = now.y !== was.y ? was.y : now.y
      const [goX, goY] = [((turnX % 2 ? -1 : 1) * room.x) / BOUNCE.x, ((turnY % 2 ? -1 : 1) * room.y) / BOUNCE.y]
      const speed = Math.hypot(goX, goY) || 1
      const start = (px: number, py: number) => {
        'worklet'
        // Quick drums: three full lights a second at most, more could harm people sensitive to flashes. A soft one for those between.
        const time = Date.now()
        const power = time - flashes.last.value < 334 ? 0 : hit.value.power
        if (power) flashes.last.value = time
        const flash = flashes.all[flashes.turn.value++ % flashes.all.length]!
        const push = lightPush({ ...hit.value, power })
        const life = (corner ? 3.2 : 2.4) * push.time
        flash.at.value = { x: box.pageX + px, y: box.pageY + py, dx: goX / speed, dy: goY / speed, corner, speed: speed * hit.value.pace, life, bright: push.bright, rise: push.rise, size: push.size }
        flash.done.value = 0
        flash.done.value = withTiming(1, { duration: life * 1000, easing: Easing.linear })
      }
      const [middleX, middleY] = [room.x * x + (size - room.x) / 2, room.y * y + (size - room.y) / 2]
      const [sideX, sideY] = [x > 0.5 ? size : 0, y > 0.5 ? size : 0]
      if (now.x !== was.x) start(sideX, corner ? sideY : middleY)
      // In a corner both ways turn: one flash for the two.
      if (now.y !== was.y && !corner) start(middleX, sideY)
    },
  )
  return (
    <View ref={screen} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Animated.View style={[{ position: 'absolute', ...box }, moving]}>
        {own ? (
          <AuthImage path={own.url} width={box.width} onFail={() => setBroken(own.url)} style={StyleSheet.absoluteFill} />
        ) : (
          logo !== undefined && <Image source={require('../../../assets/images/no-cover-mark.webp')} style={StyleSheet.absoluteFill} contentFit="fill" />
        )}
      </Animated.View>
    </View>
  )
}

/** A soft light leaving the point touched (web `.smoke-flash`), larger from a corner. */
function FlashLight({ flash, color }: { flash: Flash; color: string }) {
  const size = useWindowDimensions().width
  const style = useAnimatedStyle(() => {
    const { x, y, dx, dy, corner, speed, life, bright, rise, size: larger } = flash.at.value
    // It goes on the way the mark was going and as fast, slowing down, as it swells and fades.
    const done = flash.done.value
    const large = (corner ? 1.4 : 1) * larger
    const far = lightAt(speed, life, 0.8 * size, done * life)
    return { opacity: (corner ? 0.11 : 0.09) * bright * Math.min(1, done / rise) * (1 - done) ** 1.5, transform: [{ translateX: x - size / 2 + dx * far }, { translateY: y - size / 2 + dy * far }, { scale: large * (0.95 + 0.35 * done) }] }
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
 * over each other while `playing`, with a flash from each point the mark touches.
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
