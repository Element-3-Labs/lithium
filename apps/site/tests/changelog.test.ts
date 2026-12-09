import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { newer, releases } from '../src/lib/changelog'

const text = `# Changelog

Intro.

## 0.10.0 — 2026-12-20

### New
- Later

## 0.9.1 — 2026-12-09

### Fixed
- **Bold** and [a link](https://example.com)
`

describe('releases', () => {
  it('splits the sections in file order, without the intro', () => {
    expect(releases(text)).toEqual([
      { version: '0.10.0', date: '2026-12-20', body: '### New\n- Later' },
      { version: '0.9.1', date: '2026-12-09', body: '### Fixed\n- **Bold** and [a link](https://example.com)' },
    ])
  })

  it('leaves out releases after the announced version', () => {
    expect(releases(text, '0.9.1').map((r) => r.version)).toEqual(['0.9.1'])
    expect(releases(text, '0.10.0').map((r) => r.version)).toEqual(['0.10.0', '0.9.1'])
  })

  it('refuses a heading without a date', () => {
    expect(() => releases('## 1.0.0\n- x')).toThrow('must read')
  })

  it('compares versions by number', () => {
    expect(newer('0.10.0', '0.9.9')).toBe(true)
    expect(newer('0.5.2', '0.5.2')).toBe(false)
    expect(newer('1.0.0', '1.0.1')).toBe(false)
  })

  it('parses the real CHANGELOG.md, newest first, the Cargo version included', () => {
    const real = releases(readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8'))
    expect(real.length).toBeGreaterThan(0)
    for (let i = 1; i < real.length; i++) expect(newer(real[i - 1]!.version, real[i]!.version)).toBe(true)
    const cargo = readFileSync(new URL('../../../Cargo.toml', import.meta.url), 'utf8').match(/^version = "(.+)"/m)![1]!
    expect(real.map((r) => r.version)).toContain(cargo)
  })
})
