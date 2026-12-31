import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { colors, effects, motion, radius, rem, sizes, surfaceMix, tvScale } from '@lithium/tokens'
import { describe, expect, it } from 'vitest'

// The web keeps its CSS variables; the native apps read @lithium/tokens. They must say the same.
const css = readFileSync(join(__dirname, '../src/styles.css'), 'utf8')
// The artwork's colours, then what is worked out from them (the full player's too).
const root = [...css.matchAll(/^:root(?:, \.now-playing)? \{([^}]*)\}/gm)].map((rule) => rule[1]).join('\n')
const variable = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(root)?.[1]?.trim()

describe('styles.css matches @lithium/tokens', () => {
  it('has the same colours', () => {
    expect(variable('--art-bg')).toBe(colors.ground)
    expect(variable('--art-accent')).toBe(colors.accent)
    expect(variable('--art-accent-fg')).toBe(colors.accentForeground)
    expect(variable('--foreground')).toBe(colors.foreground)
    expect(variable('--muted-foreground')).toBe(colors.muted)
    expect(variable('--info')).toBe(colors.info)
    expect(variable('--warning')).toBe(colors.warning)
    expect(variable('--danger')).toBe(colors.danger)
    expect(variable('--success')).toBe(colors.success)
    expect(variable('--destructive-foreground')).toBe(colors.onDanger)
  })
  it('derives the surfaces with the same mixes', () => {
    const mix = (m: { ground: number; white: number }) => `color-mix(in oklab, var(--art-bg) ${m.ground}%, white ${m.white}%)`
    expect(variable('--surface')).toBe(mix(surfaceMix.surface))
    expect(variable('--surface-raised')).toBe(mix(surfaceMix.raised))
    expect(variable('--border')).toBe(mix(surfaceMix.border))
  })
  it('has the same radii, TV scale and effects', () => {
    expect(variable('--radius')).toBe(`${radius.md / rem}rem`)
    expect(css).toContain(`--radius-sm: calc(var(--radius) - ${radius.md - radius.sm}px)`)
    expect(css).toContain(`--radius-lg: calc(var(--radius) + ${radius.lg - radius.md}px)`)
    expect(css).toContain(`--radius-xl: calc(var(--radius) + ${radius.xl - radius.md}px)`)
    expect(css).toContain(`html.tv { font-size: ${tvScale * 100}%; }`)
    expect(css).toContain(`outline: ${sizes.focusRing}px solid var(--ring); outline-offset: ${sizes.focusOffset}px`)
    expect(css).toContain(`transition: background-color ${motion.base}ms ease`)
    expect(css).toMatch(new RegExp(`transparent\\);\\s*opacity: ${effects.glowOpacity};`))
    expect(css).toContain(`.bleed > [data-outside] { opacity: ${effects.dimmed}; }`)
    expect(css).toContain(`calc(3.5rem + max(0px, (100vw - ${sizes.sidebar / rem}rem - ${sizes.contentMax}px) / 2))`)
  })
})
