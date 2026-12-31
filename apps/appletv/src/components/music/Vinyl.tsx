import { smokeColors, VINYL_SPIN_UP, VINYL_TURN } from '@lithium/core'
import { memo, type ReactNode, useEffect } from 'react'
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { type SharedValue, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg'
import { px } from '@/theme'
import { useMark } from './NoCover'

/** How far round the record is (degrees). */
export type Turn = SharedValue<number>
/** Turns while `playing`, gathering speed and slowing down (web useTurn). Stopped, no frame runs; under Reduce Motion it never turns. */
export function useTurn(playing: boolean): Turn {
  const still = useReducedMotion()
  const turn = useSharedValue(0)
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
  return turn
}

/** The lights are soft: drawn this large, then enlarged. */
const LIGHT = 256
/** So is the dust, less so: its grains are to be seen (web `.vinyl-dust`). */
const DUST = 1024
/** A light on the grooves, `wide` degrees around `at`, `bright` in its middle: wedges over each other (SVG has no conic gradient). */
function Glint({ at, wide, bright, color }: { at: number; wide: number; bright: number; color: string }) {
  const steps = 10
  const point = (angle: number) => `${Math.cos((angle * Math.PI) / 180) * LIGHT} ${Math.sin((angle * Math.PI) / 180) * LIGHT}`
  return Array.from({ length: steps }, (_, i) => {
    const half = (wide / 2) * (1 - i / steps)
    return <Path key={i} d={`M0 0L${point(at - half)}L${point(at + half)}Z`} fill={color} fillOpacity={bright / steps} />
  })
}
const Light = memo(function Light({ color, turns }: { color: string; turns: boolean }) {
  const half = LIGHT / 2
  return (
    <Svg width={LIGHT} height={LIGHT} viewBox={`${-half} ${-half} ${LIGHT} ${LIGHT}`}>
      {turns ? (
        <>
          <Glint at={-73} wide={34} bright={0.15} color={color} />
          <Glint at={41} wide={26} bright={0.06} color="#fff" />
          <Glint at={126} wide={40} bright={0.12} color={color} />
          <Glint at={223} wide={26} bright={0.05} color="#fff" />
        </>
      ) : (
        <>
          <Glint at={-45} wide={50} bright={0.26} color={color} />
          <Glint at={136} wide={52} bright={0.2} color={color} />
        </>
      )}
    </Svg>
  )
})

/** The grooves, drawn once, and every now and then the wider gap between two tracks. */
const Grooves = memo(function Grooves({ x, y, radius, reach, width, height }: { x: number; y: number; radius: number; reach: number; width: number; height: number }) {
  const step = px(4)
  const gap = radius * 0.39
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <G x={x} y={y} fill="none">
        {Array.from({ length: Math.max(0, Math.ceil((reach - radius) / step)) }, (_, i) => (
          <Circle key={i} r={radius + i * step} stroke="#000" strokeOpacity={0.5} strokeWidth={step / 2} />
        ))}
        {Array.from({ length: Math.ceil(reach / gap) }, (_, i) => (
          <Circle key={`gap ${i}`} r={(i + 1) * gap} stroke="#000" strokeOpacity={0.55} strokeWidth={radius * 0.025} />
        ))}
      </G>
    </Svg>
  )
})

/**
 * Behind the whole full player, for "Vinyl" (web player/Vinyl.tsx): a record larger than the screen around the cover's
 * `middle`, whose label is `label` wide. Its grooves look the same at every angle: only the light on them, and the dust, turn.
 */
export function Vinyl({ middle: { x, y }, label, light, turn }: { middle: { x: number; y: number }; label: number; light: string; turn: Turn }) {
  const { width, height } = useWindowDimensions()
  const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
  const scale = (2 * reach) / LIGHT
  const turning = useAnimatedStyle(() => ({ transform: [{ scale }, { rotate: `${turn.value}deg` }] }))
  const dusty = useAnimatedStyle(() => ({ transform: [{ scale: (2 * reach) / DUST }, { rotate: `${turn.value}deg` }] }))
  const lamp = { position: 'absolute', left: x - LIGHT / 2, top: y - LIGHT / 2, width: LIGHT, height: LIGHT } as const
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#08080a' }]}>
      <View style={[lamp, { transform: [{ scale }] }]}>
        <Light color={light} turns={false} />
      </View>
      <Animated.View style={[lamp, turning]}>
        <Light color={light} turns />
      </Animated.View>
      <Animated.View style={[{ position: 'absolute', left: x - DUST / 2, top: y - DUST / 2, width: DUST, height: DUST, opacity: 0.11 }, dusty]}>
        <Image source={require('../../../assets/images/vinyl-noise.png')} resizeMode="repeat" style={{ width: DUST, height: DUST }} />
      </Animated.View>
      <Grooves x={x} y={y} radius={label / 2} reach={reach} width={width} height={height} />
    </View>
  )
}

/** The record's label (web VinylLabel): the round cover (`children`), or without one the logo on a plain ground, with the hole in its middle and the turntable's metal pin through it, which stays still. */
export function VinylLabel({ size, turn, children }: { size: number; turn: Turn; children: ReactNode }) {
  const { across, down, picture, colors } = useMark()
  const turning = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  const hole = size * 0.05
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: smokeColors(colors).smoke, boxShadow: '0 0 0 3px #050506, 0 0 0 4px rgba(255,255,255,0.08)' }}>
      <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }, turning]}>
        {children ?? <View style={{ width: size * across, height: size * down }}>{picture(size * across)}</View>}
      </Animated.View>
      <View style={{ position: 'absolute', left: (size - hole) / 2, top: (size - hole) / 2, width: hole, height: hole, borderRadius: hole / 2, backgroundColor: '#050506', boxShadow: '0 0 0 1px rgba(255,255,255,0.2), 1px 2px 5px 1px rgba(0,0,0,0.45)' }}>
        <Svg width={hole} height={hole} viewBox="0 0 100 100">
          <Defs>
            <RadialGradient id="pin" cx={38} cy={32} r={72} gradientUnits="userSpaceOnUse">
              <Stop offset={0} stopColor="#f2f3f5" />
              <Stop offset={0.39} stopColor="#a9acb4" />
              <Stop offset={0.72} stopColor="#5d6068" />
              <Stop offset={1} stopColor="#c9ccd2" />
            </RadialGradient>
            <RadialGradient id="shine" cx={40} cy={36} r={17} gradientUnits="userSpaceOnUse">
              <Stop offset={0} stopColor="#fff" />
              <Stop offset={1} stopColor="#fff" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={50} cy={50} r={40} fill="url(#pin)" />
          <Circle cx={50} cy={50} r={27} fill="none" stroke="#000" strokeOpacity={0.3} strokeWidth={3} />
          <Circle cx={40} cy={36} r={17} fill="url(#shine)" />
        </Svg>
      </View>
    </View>
  )
}
