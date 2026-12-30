import assert from 'node:assert/strict'
import { test } from 'node:test'
import { body } from './e2e-issue.mjs'

const run = { outcome: 'failure', since: 'a'.repeat(40), sha: 'b'.repeat(40), repository: 'o/r', run: '7', branch: 'release/1.2.0' }

test('nothing to say when all passed', () => assert.equal(body([{ name: 'home', result: 'passed' }], { ...run, outcome: 'success' }), null))

test('broken and unsteady scripts apart, with their logs, which stay in their block', () => {
  const text = body([{ name: 'home', result: 'failed', tail: 'x ``` y' }, { name: 'queue', result: 'failed', tail: 'late', unsteady: true }, { name: 'ok', result: 'passed' }], run)
  assert.match(text, /Broken[\s\S]*\*\*home\*\*[\s\S]*Unsteady[\s\S]*\*\*queue\*\*/)
  assert.match(text, /The last run on release\/1\.2\.0/)
  assert.match(text, /x ''' y/)
  assert.match(text, /compare\/a{40}\.\.\.b{40}/)
  assert.match(text, /pnpm test:related home queue/)
})

test('a run that stopped early is said too', () => assert.match(body([], run), /stopped before/))
