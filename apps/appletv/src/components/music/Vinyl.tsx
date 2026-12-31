import { ARM, ARM_HEAD, ARM_JUMP, ARM_SWING, ARM_TUBE, armAngle, smokeColors, VINYL_SPIN_UP, VINYL_TURN } from '@lithium/core'
import { memo, type ReactNode, useEffect, useRef } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, type SharedValue, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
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
 * `middle`, whose label is `label` wide. Its grooves look the same at every angle: only the light on them turns.
 */
export function Vinyl({ middle: { x, y }, label, light, turn, position, duration, arm }: { middle: { x: number; y: number }; label: number; light: string; turn: Turn; position: number; duration: number; /** Whether the tonearm shows. */ arm: boolean }) {
  const { width, height } = useWindowDimensions()
  const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
  const scale = (2 * reach) / LIGHT
  const turning = useAnimatedStyle(() => ({ transform: [{ scale }, { rotate: `${turn.value}deg` }] }))
  const lamp = { position: 'absolute', left: x - LIGHT / 2, top: y - LIGHT / 2, width: LIGHT, height: LIGHT } as const
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#08080a' }]}>
      <View style={[lamp, { transform: [{ scale }] }]}>
        <Light color={light} turns={false} />
      </View>
      <Animated.View style={[lamp, turning]}>
        <Light color={light} turns />
      </Animated.View>
      <Grooves x={x} y={y} radius={label / 2} reach={reach} width={width} height={height} />
      <Arm x={x} y={y} radius={label / 2} position={position} duration={duration} shown={arm} />
    </View>
  )
}

/** The tonearm (web Arm). A jump in the song, or another song: it lifts, swings over and comes down. */
function Arm({ x, y, radius, position, duration, shown }: { x: number; y: number; radius: number; position: number; duration: number; shown: boolean }) {
  const angle = armAngle(position, duration)
  const still = useReducedMotion()
  const at = useSharedValue(angle)
  const lift = useSharedValue(0)
  const opacity = useSharedValue(shown ? 1 : 0)
  /** Where it goes, and until when it swings. */
  const goes = useRef({ to: angle, until: 0 })
  useEffect(() => {
    const swing = Math.abs(angle - goes.current.to) > ARM_JUMP
    if (!swing && Date.now() < goes.current.until) return
    goes.current = { to: angle, until: swing ? Date.now() + ARM_SWING : 0 }
    at.value = withTiming(angle, swing ? { duration: ARM_SWING, easing: Easing.bezier(0.45, 0, 0.3, 1) } : { duration: 300, easing: Easing.linear })
    if (swing && !still) lift.value = withSequence(withTiming(1, { duration: 250 }), withTiming(1, { duration: ARM_SWING - 500 }), withTiming(0, { duration: 250 }))
  }, [angle, at, lift, still])
  useEffect(() => void (opacity.value = withTiming(shown ? 1 : 0, { duration: 200 })), [shown, opacity])
  // Its box is around what it turns about: it turns about its middle.
  const half = { across: (ARM.length + 0.2) * radius, down: 0.4 * radius }
  const box = { position: 'absolute', left: x + ARM.x * radius - half.across, top: y + ARM.y * radius - half.down, width: 2 * half.across, height: 2 * half.down } as const
  const view = { width: box.width, height: box.height, viewBox: `${-ARM.length - 0.2} -0.4 ${2 * ARM.length + 0.4} 0.8` }
  const body = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ rotate: `${at.value}deg` }, { scale: 1 + 0.02 * lift.value }] }))
  const shadow = useAnimatedStyle(() => ({ opacity: opacity.value * (0.45 - 0.15 * lift.value), transform: [{ translateX: radius * (0.02 + 0.03 * lift.value) }, { translateY: radius * (0.04 + 0.08 * lift.value) }, { rotate: `${at.value}deg` }] }))
  return (
    <>
      <Animated.View style={[box, shadow]}>
        <Svg {...view}>
          <Path d={ARM_TUBE} fill="none" stroke="#000" strokeWidth={0.06} strokeLinejoin="round" />
          <Path d={ARM_HEAD} fill="#000" />
        </Svg>
      </Animated.View>
      <Animated.View style={[box, body]}>
        <Svg {...view}>
          <Defs>
            <LinearGradient id="metal" x1={0} y1={-0.03} x2={0} y2={0.03} gradientUnits="userSpaceOnUse">
              <Stop offset={0} stopColor="#8d9097" />
              <Stop offset={0.35} stopColor="#eceef1" />
              <Stop offset={1} stopColor="#5c5f66" />
            </LinearGradient>
          </Defs>
          <Path d={ARM_TUBE} fill="none" stroke="url(#metal)" strokeWidth={0.046} strokeLinejoin="round" />
          <Rect x={-0.56} y={-0.11} width={0.26} height={0.22} rx={0.03} fill="#34363c" />
          <Circle r={0.17} fill="#26282d" stroke="#4a4d54" strokeWidth={0.015} />
          <Circle r={0.07} fill="#8d9097" />
          <Path d={ARM_HEAD} fill="#1b1c20" stroke="#6a6d75" strokeWidth={0.01} strokeLinejoin="round" />
        </Svg>
      </Animated.View>
    </>
  )
}

/** The record's label (web VinylLabel): the round cover (`children`), or without one the logo on a plain ground, with the hole in its middle. */
export function VinylLabel({ size, turn, children }: { size: number; turn: Turn; children: ReactNode }) {
  const { across, down, picture, colors } = useMark()
  const turning = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }))
  const hole = size * 0.032
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: smokeColors(colors).smoke, boxShadow: '0 0 0 3px #050506, 0 0 0 4px rgba(255,255,255,0.08)' }}>
      <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }, turning]}>
        {children ?? <View style={{ width: size * across, height: size * down }}>{picture(size * across)}</View>}
      </Animated.View>
      <View style={{ position: 'absolute', left: (size - hole) / 2, top: (size - hole) / 2, width: hole, height: hole, borderRadius: hole / 2, backgroundColor: '#050506', boxShadow: '0 0 0 1px rgba(255,255,255,0.25)' }} />
    </View>
  )
}
