import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, test } from 'vitest'
// @ts-expect-error plain JavaScript, run by node as it is
import { codeFiles, keyOf, passedScripts } from './passed.mjs'

const dir = mkdtempSync(join(tmpdir(), 'e2e-passed-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const store = join(dir, 'store')
beforeEach(() => rmSync(store, { recursive: true, force: true }))

/** `calendar.ts` is about calendar, `music.ts` about music; the picker can't place `odd`. */
const picks = (changed: string[]) => (changed.includes('odd') ? null : new Set(changed.map((file) => file.replace('.ts', ''))))
const code = { 'calendar.ts': '1', 'music.ts': '1' }
const both = ['calendar', 'music']

test('a script runs again after a change it is about, and not after another', () => {
  passedScripts(store, code).add(both)
  expect(passedScripts(store, code).still(both, picks)).toEqual(both)
  expect(passedScripts(store, { ...code, 'music.ts': '2' }).still(both, picks)).toEqual(['calendar'])
  // Added, deleted, or not placed.
  expect(passedScripts(store, { 'music.ts': '1' }).still(both, picks)).toEqual(['music'])
  expect(passedScripts(store, { ...code, odd: '1' }).still(both, picks)).toEqual([])
})

test('a generated file that changed alone runs nothing again', () => {
  passedScripts(store, { ...code, 'schema.d.ts': '1' }).add(both)
  const none = (changed: string[]) => picks(changed.filter((file) => file !== 'schema.d.ts'))
  expect(passedScripts(store, { ...code, 'schema.d.ts': '2' }).still(both, none)).toEqual(both)
})

test('changes in a row are compared with the version that ran', () => {
  passedScripts(store, code).add(both)
  // Only music ran on the second version: calendar's skip there is no pass.
  const second = { 'calendar.ts': '2', 'music.ts': '2' }
  passedScripts(store, second).add(['music'])
  expect(passedScripts(store, { ...second, 'other.ts': '1' }).still(both, picks)).toEqual(['music'])
  // Back to what passed.
  expect(passedScripts(store, code).still(both, picks)).toEqual(both)
})

test('asked for by name, only the very same code counts; what failed is not there', () => {
  passedScripts(store, code).add(['calendar'])
  passedScripts(store, code).add([])
  expect(passedScripts(store, code).same(both)).toEqual(['calendar'])
  expect(passedScripts(store, { ...code, 'music.ts': '2' }).same(both)).toEqual([])
})

test('the newest 50 versions are kept', () => {
  for (let i = 0; i < 55; i++) passedScripts(store, { a: String(i) }).add(['calendar'])
  expect(readdirSync(store)).toHaveLength(50)
})

test('the code: edited, new and deleted files count, documents and unit tests do not, nor does committing', () => {
  const repo = join(dir, 'repo')
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo })
  git('init', '-q')
  for (const file of ['a.ts', 'b.ts', 'README.md', 'a.test.ts']) writeFileSync(join(repo, file), 'one')
  git('add', '.')
  git('commit', '-qm', 'first')
  const first = codeFiles(repo)
  expect(Object.keys(first)).toEqual(['a.ts', 'b.ts'])
  writeFileSync(join(repo, 'README.md'), 'two')
  expect(keyOf(codeFiles(repo))).toBe(keyOf(first))
  expect(keyOf(codeFiles(repo, { 'env/BROWSERS': 'webkit' }))).not.toBe(keyOf(first))
  writeFileSync(join(repo, 'a.ts'), 'two')
  writeFileSync(join(repo, 'é new.ts'), 'new')
  rmSync(join(repo, 'b.ts'))
  const edited = codeFiles(repo)
  expect(Object.keys(edited)).toEqual(['a.ts', 'é new.ts'])
  expect(edited['a.ts']).not.toBe(first['a.ts'])
  git('add', '-A')
  git('commit', '-qm', 'second')
  expect(codeFiles(repo)).toEqual(edited)
})
