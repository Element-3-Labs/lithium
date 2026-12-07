import { useEffect, useRef } from 'react'

/** The theme's own colours, as the browser resolves them (the accent follows the artwork). */
// Bright ones only: a dark shade disappears on the dark page.
const SHADES = ['var(--primary)', 'var(--primary)', 'color-mix(in oklab, var(--primary) 70%, white)', 'color-mix(in oklab, var(--primary) 40%, white)', 'var(--foreground)']

function themeColors(): string[] {
  const probe = document.createElement('span')
  document.body.append(probe)
  const colors = SHADES.map((shade) => {
    probe.style.color = shade
    return getComputedStyle(probe).color
  })
  probe.remove()
  return colors
}

/**
 * A short burst of confetti over the page, once, in the theme's colours. Decoration only: hidden
 * from screen readers, never in the way of clicks, and left out when motion is reduced.
 */
export default function Confetti() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current
    const context = el?.getContext('2d')
    if (!el || !context || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const scale = devicePixelRatio || 1
    const width = innerWidth
    const height = innerHeight
    el.width = width * scale
    el.height = height * scale
    context.scale(scale, scale)
    const colors = themeColors()
    // Three waves: both lower corners at once, a second volley a beat later, then a shower from the top.
    const throwFrom = (count: number, delay: number, from: 'corners' | 'top') =>
      Array.from({ length: count }, (_, i) => {
        const left = i % 2 === 0
        const top = from === 'top'
        const angle = top ? 90 + (Math.random() - 0.5) * 40 : (left ? -62 : -118) + (Math.random() - 0.5) * 56
        const speed = top ? 2 + Math.random() * 4 : 18 + Math.random() * 16
        return {
          delay,
          x: top ? Math.random() * width : left ? 0 : width,
          y: top ? -20 - Math.random() * height * 0.4 : height * 0.9,
          vx: Math.cos((angle * Math.PI) / 180) * speed,
          vy: Math.sin((angle * Math.PI) / 180) * speed,
          size: 8 + Math.random() * 8,
          spin: Math.random() * Math.PI,
          turn: (Math.random() - 0.5) * 0.35,
          color: colors[Math.floor(Math.random() * colors.length)]!,
        }
      })
    const pieces = [...throwFrom(220, 0, 'corners'), ...throwFrom(160, 350, 'corners'), ...throwFrom(140, 600, 'top')]
    const duration = 6000
    const start = performance.now()
    let frame = requestAnimationFrame(function draw(now) {
      const t = now - start
      context.clearRect(0, 0, width, height)
      context.globalAlpha = Math.max(0, Math.min(1, (duration - t) / 800))
      for (const p of pieces) {
        if (t < p.delay) continue
        // Thrown up fast, then air slows it and it flutters down.
        p.vy = Math.min(p.vy + 0.3, 2.2)
        p.vx = p.vx * 0.97 + Math.sin(p.spin) * 0.15
        p.x += p.vx
        p.y += p.vy
        p.spin += p.turn
        context.save()
        context.translate(p.x, p.y)
        context.rotate(p.spin)
        context.fillStyle = p.color
        // A paper strip turning over: its height follows the spin.
        context.fillRect(-p.size / 2, -p.size / 4, p.size, (p.size / 2) * Math.abs(Math.cos(p.spin * 2)) + 1)
        context.restore()
      }
      if (t < duration) frame = requestAnimationFrame(draw)
      else context.clearRect(0, 0, width, height)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 z-50 size-full" />
}
