import { createMembrane } from '@lithium/core'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cn, hearBass, optionOf } from '../sdk'
import { REACT } from './manifest'

/**
 * Moves the covers like a loudspeaker membrane with the song's bass while "React to the music" is on
 * (`createMembrane`: a spring, so it punches and settles, never jitters). It eases in and out when
 * turned on or off, paused or played. Frames run only while it moves. Without `sound`, still.
 */
export function Membrane({ sound: audio, playing, children }: { sound: HTMLMediaElement | null; playing: boolean; children: ReactNode }) {
  const on = optionOf(REACT).use()
  const cover = useRef<HTMLDivElement>(null)
  const [motion] = useState(createMembrane)
  const hearing = useRef<ReturnType<typeof hearBass>>(null)
  useEffect(() => {
    const element = cover.current
    if (!element || !audio) return
    if (on) hearing.current ??= hearBass(audio)
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const scale = motion.step(hearing.current?.level() ?? null, (now - last) / 1000, on && playing)
      last = now
      element.style.transform = scale === 1 ? '' : `scale(${scale.toFixed(4)})`
      // At rest, off or paused: no frames until that changes.
      if ((!on || !playing) && Math.abs(scale - 1) < 1e-4) {
        element.style.transform = ''
        if (!on) (hearing.current?.stop(), (hearing.current = null))
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [on, playing, audio, motion])
  // Gone (closed, the lyrics in its place), or another song's element: the app stops listening to this one.
  useEffect(
    () => () => {
      hearing.current?.stop()
      hearing.current = null
      if (cover.current) cover.current.style.transform = ''
    },
    [audio],
  )
  return (
    // Isolated: the covers' own order stays inside, under the choices over them.
    <div ref={cover} data-membrane className={cn('absolute inset-0 isolate', audio && 'will-change-transform')}>
      {children}
    </div>
  )
}
