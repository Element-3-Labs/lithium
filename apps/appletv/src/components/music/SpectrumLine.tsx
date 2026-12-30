import { linePoints, type LineWay, newSpectrum, stepSpectrum } from '@lithium/core'
import { type ReactNode, useEffect, useMemo } from 'react'
import { PixelRatio, View } from 'react-native'
import Animated, { type SharedValue, useAnimatedProps, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { useTheme } from '@/lib/artwork'
import { coverGlow } from '@/lib/coverGlow'
import { hearSpectrum } from '@/lib/membrane'

const Line = Animated.createAnimatedComponent(Path)

/** The room around the line, for its halo (web SpectrumLine). */
const AROUND = 40
/** The halo: ever wider and fainter strokes (web SpectrumLine: each of these is two of its sixteen, a TV draws them on its processor). */
const HALO = Array.from({ length: 8 }, (_, i) => [62.15 - 7.4 * i, 0.008 + 0.05 * (((2 * i) / 15) ** 1.6 + ((2 * i + 1) / 15) ** 1.6)] as const)
/** The halo is soft: it's drawn this many times smaller, then enlarged. The line itself has the pixels of a 1080p screen, on a 4K one too (as the web's on a TV): each frame is drawn by the processor. */
const SMALLER = 6
const LINE_SMALLER = PixelRatio.get()

/** An SVG path through the points; `every`: only one in so many (and the last). */
function pathOf(points: number[], every = 1): string {
  'worklet'
  const last = points.length - 2
  let path = `M${points[0]} ${points[1]}`
  for (let i = 2 * every; i < last; i += 2 * every) path += `L${Math.round(points[i]! * 10) / 10} ${Math.round(points[i + 1]! * 10) / 10}`
  return `${path}L${points[last]} ${points[last + 1]}`
}

/**
 * The line of the full player's "Audio spectrum" (web player/SpectrumLine.tsx), behind the page: from the
 * screen's left edge to the seekbar's left end (`join`), where it bends with the music (core `spectrum.ts`),
 * then the bar's played part, `width` long, up to its `handle` (0 to 1). It's worked out on the UI thread, 30 times a second,
 * only while something moves; under Reduce Motion it's a still, straight line.
 */
export function SpectrumLine({ y, join, width, handle, playing, taken }: { /** The seekbar's middle. */ y: number; join: number; width: number; handle: SharedValue<number>; playing: boolean; /** Something else is there (the lyrics): only the seekbar's part shows. */ taken: boolean }) {
  const theme = useTheme()
  const glow = coverGlow.use()
  const still = useReducedMotion()
  const moves = playing && !still
  const high = Math.min(y * 2 * 0.28, 220)
  const way = useMemo((): Omit<LineWay, 'handle'> => ({ y: high + AROUND, start: taken ? join : 0, join, high }), [high, join, taken])
  /** The bands last heard, and when. */
  const heard = useSharedValue<{ levels: number[]; at: number } | null>(null)
  const spectrum = useSharedValue(newSpectrum())
  const current = useSharedValue(0)

  useEffect(() => (moves ? hearSpectrum((levels) => void (heard.value = { levels, at: Date.now() })) : undefined), [moves, heard])

  const since = useSharedValue(0)
  const clock = useFrameCallback((frame) => {
    since.value += (frame.timeSincePreviousFrame ?? 0) / 1000
    if (since.value < 0.03) return
    const dt = Math.min(since.value, 0.1)
    since.value = 0
    // Nothing for half a second: a song the tap can't hear.
    const levels = heard.value && Date.now() - heard.value.at < 500 ? heard.value.levels : null
    spectrum.value = stepSpectrum(spectrum.value, levels, dt, moves)
    current.value += ((moves && glow ? 1 : 0) - current.value) * (1 - Math.exp(-dt / 0.15))
  }, false)
  useEffect(() => {
    clock.setActive(true)
    // Paused: the time to ease flat, then no frames.
    const rest = moves ? undefined : setTimeout(() => clock.setActive(false), 1500)
    return () => (clearTimeout(rest), clock.setActive(false))
  }, [clock, moves])

  const at = useDerivedValue((): LineWay => ({ ...way, handle: join + width * handle.value }))
  const smooth = useDerivedValue(() => (glow ? pathOf(linePoints(at.value, spectrum.value, null), 6) : ''))
  const halo = useAnimatedProps(() => ({ d: smooth.value }))
  const main = useDerivedValue(() => pathOf(linePoints(at.value, spectrum.value, glow ? { seed: 1, push: current.value } : null)))
  const middle = useAnimatedProps(() => ({ d: main.value }))
  // Two more strands around it, thinner, there only with the current: one path for both.
  const strands = useAnimatedProps(() => {
    const strand = (seed: number) => pathOf(linePoints(at.value, spectrum.value, { seed, push: 1.6 * current.value }))
    return { d: glow && current.value > 0.01 ? strand(2) + strand(3) : 'M0 0', strokeOpacity: 0.6 * current.value }
  })

  const size = { width: join + width + AROUND, height: high + 2 * AROUND }
  const stroke = { fill: 'none', stroke: theme.accent, strokeLinecap: 'round', strokeLinejoin: 'bevel' } as const
  return (
    <View testID="spectrum" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: y - high - AROUND, ...size }}>
      {glow && (
        <Drawn smaller={SMALLER} size={size}>
          {HALO.map(([wide, alpha]) => (
            <Line key={wide} animatedProps={halo} {...stroke} strokeLinejoin="round" strokeWidth={wide} strokeOpacity={alpha} />
          ))}
        </Drawn>
      )}
      <Drawn smaller={LINE_SMALLER} size={size}>
        {glow && <Line animatedProps={strands} {...stroke} strokeWidth={1.3} />}
        <Line animatedProps={middle} {...stroke} strokeWidth={glow ? 3 : 4} />
        {/* The white heat in its middle. */}
        {glow && <Line animatedProps={middle} {...stroke} stroke="#fff" strokeWidth={1.2} strokeOpacity={0.75} />}
      </Drawn>
    </View>
  )
}

/** A drawing of `size`, drawn `smaller` times smaller and enlarged. */
function Drawn({ smaller, size: { width, height }, children }: { smaller: number; size: { width: number; height: number }; children: ReactNode }) {
  return (
    <Svg width={width / smaller} height={height / smaller} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ position: 'absolute', transformOrigin: 'top left', transform: [{ scale: smaller }] }}>
      {children}
    </Svg>
  )
}
