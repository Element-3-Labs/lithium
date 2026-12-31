import { describe, expect, it } from 'vitest'
import { visualizers } from './registry'

const files = import.meta.glob<string>('./*/*.{ts,tsx}', { eager: true, query: '?raw', import: 'default' })
const styles = import.meta.glob<string>('./*/*.css', { eager: true, query: '?raw', import: 'default' })
/** Lithium's own may also use `builtin.ts`: one more here is a decision, not a detail. */
const BUILT_IN = ['queue', 'spectrum', 'night-drive']

describe('a visualizer', () => {
  it('uses only the sdk, its own folder and packages', () => {
    for (const [path, text] of Object.entries(files)) {
      const folder = path.split('/')[1]!
      for (const [, from] of text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
        const own = /^\.\/[^/]+$/.test(from!) || from === '../sdk' || (from === '../builtin' && BUILT_IN.includes(folder))
        expect(own || !/^[.@]\/|^\.\./.test(from!), `${path} imports ${from}`).toBe(true)
      }
    }
  })
  it('has its styles in its own folder, and only for itself', () => {
    expect(Object.keys(styles).length).toBeGreaterThan(0)
    for (const [path, text] of Object.entries(styles)) expect(text, path).not.toMatch(/^(\*|body|html|:root)\s*\{/m)
  })
  it('has an id, a name and a place in the menu of its own', () => {
    const all = visualizers()
    expect(all.length).toBeGreaterThan(4)
    for (const key of ['id', 'label', 'order'] as const) expect(new Set(all.map((one) => one[key])).size).toBe(all.length)
    const keys = all.flatMap(({ options }) => (options ?? []).map(({ key }) => key))
    expect(new Set(keys).size).toBe(keys.length)
  })
})
