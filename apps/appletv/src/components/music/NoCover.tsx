import type { Schemas } from '@lithium/api-client'
import { BOUNCE, bounceAt, bounceStart, LITHIUM_MARK, markSize, smokeColors, unwrap } from '@lithium/core'
import { Image } from 'expo-image'
import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, measure, type SharedValue, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { AuthImage } from '@/components/AuthImage'
import { useSession } from '@/lib/session'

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

/** A flash in the smoke: where the mark touched a side (on the screen), the way it was going (length 1), whether in a corner, and how far it is (0 to 1: over). */
interface Flash {
  at: SharedValue<{ x: number; y: number; dx: number; dy: number; corner: boolean }>
  done: SharedValue<number>
}
/** One flash for each way the mark moves: a hit on the side doesn't cut short the one on the top. */
export type Flashes = { x: Flash; y: Flash }
function useFlash(): Flash {
  const at = useSharedValue({ x: 0, y: 0, dx: 0, dy: 0, corner: false })
  const done = useSharedValue(1)
  return useMemo(() => ({ at, done }), [at, done])
}
export function useFlashes(): Flashes {
  const x = useFlash()
  const y = useFlash()
  return useMemo(() => ({ x, y }), [x, y])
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
export function BouncingMark({ start, size, playing, position, flashes }: { start: string; size: number; playing: boolean; position: number; flashes: Flashes }) {
  const still = useReducedMotion()
  // Where it starts, once: from then on its clock keeps the time.
  const [from] = useState(() => bounceStart(start) + position)
  const at = useClock(from, playing && !still)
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
      const start = (flash: Flash, px: number, py: number) => {
        'worklet'
        flash.at.value = { x: box.pageX + px, y: box.pageY + py, dx: goX / speed, dy: goY / speed, corner }
        flash.done.value = 0
        flash.done.value = withTiming(1, { duration: corner ? 3200 : 2400, easing: Easing.out(Easing.quad) })
      }
      const [middleX, middleY] = [room.x * x + (size - room.x) / 2, room.y * y + (size - room.y) / 2]
      const [sideX, sideY] = [x > 0.5 ? size : 0, y > 0.5 ? size : 0]
      if (now.x !== was.x) start(flashes.x, sideX, corner ? sideY : middleY)
      // In a corner both ways turn: one flash for the two.
      if (now.y !== was.y && !corner) start(flashes.y, middleX, sideY)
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
    const { x, y, dx, dy, corner } = flash.at.value
    // It goes on the way the mark was going, about about a sixth of its size far, swelling and fading.
    const done = flash.done.value
    const large = corner ? 1.4 : 1
    const far = done * large * size * 0.18
    return { opacity: (corner ? 0.3 : 0.25) * Math.min(1, done / 0.2) * (1 - done), transform: [{ translateX: x - size / 2 + dx * far }, { translateY: y - size / 2 + dy * far }, { scale: large * (0.4 + 0.6 * done) }] }
  })
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: size, height: size }, style]}>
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
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: colors.ground }]}>
      <Animated.View style={[layer, body]}>
        <Image source={require('../../../assets/images/no-cover-smoke.webp')} tintColor={colors.smoke} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      <Animated.View style={[layer, light]}>
        <Image source={require('../../../assets/images/no-cover-light.webp')} tintColor={colors.light} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      <FlashLight flash={flashes.x} color={colors.light} />
      <FlashLight flash={flashes.y} color={colors.light} />
    </View>
  )
}
