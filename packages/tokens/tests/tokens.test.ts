import { describe, expect, it } from 'vitest'
import { colors, flatten, mixOklab, surfaceMix } from '../src'

const step = (ground: string, { ground: g, white }: { ground: number; white: number }) => flatten(mixOklab(ground, g, '#ffffff', white), ground)

describe('mixOklab', () => {
  it('gives DESIGN.md’s surfaces over the default ground, as browsers draw them', () => {
    expect(step(colors.ground, surfaceMix.surface)).toBe('#1f2023')
    expect(step(colors.ground, surfaceMix.raised)).toBe('#27282a')
    expect(step(colors.ground, surfaceMix.border)).toBe('#2b2c2f')
  })
  it('leaves the missing weight as transparency, like CSS', () => {
    expect(mixOklab('#141518', 88, '#ffffff', 6)).toMatch(/^#[0-9a-f]{6}f0$/)
    expect(mixOklab('#000000', 50, '#ffffff', 50)).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('keeps the ends and scales weights over 100', () => {
    expect(mixOklab('#e5a00d', 100, '#ffffff', 0)).toBe('#e5a00d')
    expect(mixOklab('#141518', 0, '#ffffff', 100)).toBe('#ffffff')
    expect(mixOklab('#123456', 120, '#ffffff', 80)).toBe(mixOklab('#123456', 60, '#ffffff', 40))
  })
  it('refuses what isn’t a colour', () => {
    expect(() => mixOklab('red', 50, '#fff', 50)).toThrow()
    expect(() => mixOklab('#141518', 0, '#ffffff', 0)).toThrow()
  })
})
