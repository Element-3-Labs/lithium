import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const folders = readdirSync(__dirname, { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => name)
/** Lithium's own may also use `builtin.ts`: one more here is a decision, not a detail. */
const BUILT_IN = ['queue', 'spectrum']

describe('a visualizer', () => {
  it.each(folders)('%s uses only the sdk, its own folder and packages', (folder) => {
    for (const file of readdirSync(join(__dirname, folder)).filter((name) => /\.tsx?$/.test(name))) {
      const text = readFileSync(join(__dirname, folder, file), 'utf8')
      for (const [, from] of text.matchAll(/(?:from|import|require)\s*\(?\s*'([^']+)'/g)) {
        const own = /^\.\/[^/]+$/.test(from!) || from === '../sdk' || (from === '../builtin' && BUILT_IN.includes(folder))
        expect(own || !/^[.@]\/|^\.\./.test(from!), `${folder}/${file} imports ${from}`).toBe(true)
      }
    }
  })
  it('is in the list', () => {
    const list = readFileSync(join(__dirname, 'registry.ts'), 'utf8')
    for (const folder of folders) expect(list).toContain(`'./${folder}/view'`)
  })
})
