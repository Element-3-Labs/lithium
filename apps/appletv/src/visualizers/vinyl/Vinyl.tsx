import { smokeColors, VINYL_EXTENT, VINYL_GAPS, VINYL_SPIN_UP, VINYL_TURN, vinylLight } from '@lithium/core'
import { memo, useEffect } from 'react'
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { makeMutable, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, G } from 'react-native-svg'
import { type CoverProps, onRecord, type SceneProps, useLogo, useMark } from '../sdk'

/** How far round the record is (degrees). Kept here, as there's one player: the record turns it, and its labels with it. */
const turn = makeMutable(0)
/** Turns while `playing`, gathering speed and slowing down (web useTurn). Stopped, no frame runs; under Reduce Motion it never turns. */
function useTurning(playing: boolean) {
  const still = useReducedMotion()
  const speed = useSharedValue(0)
  const on = useSharedValue(false)
  const clock = useFrameCallback((frame) => {
    const dt = Math.min(frame.timeSincePreviousFrame ?? 0, 100)
    if (!on.value && speed.value === 0) return
    speed.value = Math.max(0, Math.min(1, speed.value + ((on.value ? 1 : -1) * dt) / VINYL_SPIN_UP))
    turn.value = (turn.value + (speed.value * dt * 360) / VINYL_TURN) % 360
  }, false)
  useEffect(() => {
    on.value = playing && !still
    if (playing && !still) return clock.setActive(true)
    const stop = setTimeout(() => clock.setActive(false), VINYL_SPIN_UP + 200)
    return () => clearTimeout(stop)
  }, [playing, still, on, clock])
}

/** The gaps between tracks, drawn once: a dark line, and the light on its far edge (web GAPS). */
const Gaps = memo(function Gaps({ x, y, radius, width, height }: { x: number; y: number; radius: number; width: number; height: number }) {
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <G x={x} y={y} fill="none">
        {VINYL_GAPS.map((gap) => (
          <G key={gap}>
            <Circle r={(gap - 0.001) * radius} stroke="#000" strokeOpacity={0.8} strokeWidth={radius * 0.01} />
            <Circle r={(gap + 0.007) * radius} stroke="#fff" strokeOpacity={0.06} strokeWidth={radius * 0.005} />
          </G>
        ))}
      </G>
    </Svg>
  )
})

/**
 * Behind the whole full player, for "Vinyl" (web player/Vinyl.tsx): a record larger than the screen around the cover's
 * `middle`, whose label is `size` wide. The lamp's light stays where it is; the wear of the grooves turns over it.
 */
export function Vinyl({ middle: { x, y }, size, song, playing, sound }: SceneProps) {
  useTurning(playing)
  const still = useReducedMotion()
  const heard = !!sound && !still
  useEffect(() => (heard ? onRecord() : undefined), [heard])
  const logo = useLogo()
  const light = vinylLight(song.poster ? song.colors : logo?.colors)
  const { width, height } = useWindowDimensions()
  const half = Math.max((size / 2) * VINYL_EXTENT, Math.hypot(Math.max(x, width - x), Math.max(y, height - y)))
  const turning = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  const place = { position: 'absolute', left: x - half, top: y - half, width: 2 * half, height: 2 * half } as const
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#08080a' }]}>
      <Image source={require('./light.webp')} tintColor={light} style={[place, { opacity: 0.4 }]} />
      <Animated.Image source={require('./wear.webp')} style={[place, turning]} />
      <Gaps x={x} y={y} radius={size / 2} width={width} height={height} />
    </View>
  )
}

/** The record's label (web VinylLabel): the round cover (`picture`), or without one the logo on a plain ground, with the hole in its middle and the turntable's metal pin through it, which stays still. */
export function VinylLabel({ size, picture: cover }: CoverProps) {
  const { across, down, picture, colors } = useMark()
  const turning = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  const hole = size * 0.056
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: smokeColors(colors).smoke, boxShadow: '0 0 0 1px rgba(0,0,0,0.7)' }}>
      <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }, turning]}>
        {cover?.(size / 2) ?? <View style={{ width: size * across, height: size * down }}>{picture(size * across)}</View>}
      </Animated.View>
      <View style={{ position: 'absolute', left: (size - hole) / 2, top: (size - hole) / 2, width: hole, height: hole, borderRadius: hole / 2, boxShadow: '0 0 1px rgba(0,0,0,0.6), -2px 3px 5px rgba(0,0,0,0.4)' }}>
        <Image source={require('./pin.webp')} style={{ width: hole, height: hole }} />
      </View>
    </View>
  )
}
