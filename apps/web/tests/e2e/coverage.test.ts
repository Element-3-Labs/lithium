import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { catalog } from '../../../site/src/data/catalog'
import { coverage } from './coverage'

const titles = catalog.flatMap((group) => group.features.map((f) => f.title))
const here = join(process.cwd(), 'tests/e2e')

test('every feature of the website has an e2e script, and the map names no other feature', () => {
  expect(Object.keys(coverage).sort()).toEqual([...titles].sort())
  expect(Object.entries(coverage).flatMap(([title, c]) => (Array.isArray(c) && c.length === 0 ? [title] : []))).toEqual([])
})

test('no feature waits for its script', () => {
  expect(Object.entries(coverage).flatMap(([title, c]) => ('todo' in c ? [title] : []))).toEqual([])
})

test('every script named exists', () => {
  const named = new Set(Object.values(coverage).flatMap((c) => (Array.isArray(c) ? c : [])))
  expect([...named].filter((name) => !existsSync(join(here, `${name}.mjs`)))).toEqual([])
})
