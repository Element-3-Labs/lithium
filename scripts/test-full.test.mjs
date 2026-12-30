import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describe, newestRelease, warning } from './test-full.mjs'

test('the open release is the one with the highest version', () => {
  assert.equal(newestRelease(['release/0.9.9', 'release/0.9.16', '', 'release/old']), 'release/0.9.16')
  assert.equal(newestRelease(['']), undefined)
})

const run = { status: 'completed', conclusion: 'failure', headSha: '0123456789ab', createdAt: '2026-12-28T12:00:00Z', url: 'https://x/1' }
test('a run says how it ended, or that it goes on, or that there is none', () => {
  assert.equal(describe('e2e', run), 'e2e: failure, 012345678, 2026-12-28T12:00:00Z\n  https://x/1')
  assert.match(describe('e2e', { ...run, status: 'in_progress', conclusion: '' }), /^e2e: in progress,/)
  assert.equal(describe('e2e', undefined), 'e2e: no run yet')
})

test('a full run that fails, is too old or never ended is said; one that goes on or was cancelled is not the last', () => {
  const now = Date.parse('2026-12-29T12:00:00Z')
  const ended = (conclusion, createdAt = '2026-12-28T12:00:00Z') => ({ ...run, conclusion, createdAt })
  const say = (...runs) => warning('e2e', runs, { now, overdue: 2 * 24 * 3600_000 })
  assert.equal(say(ended('success')), null)
  assert.match(say(ended('failure')), /fails on main.*https:\/\/x\/1/)
  assert.match(say(ended(''), ended('cancelled'), ended('failure'), ended('success')), /fails/)
  assert.match(say(ended('success', '2026-12-25T12:00:00Z')), /4 days ago/)
  assert.equal(warning('ci', [ended('success', '2026-12-01T12:00:00Z')], { now }), null)
  assert.match(say(), /never ran/)
  assert.match(warning('e2e', [], { on: 'release/1.2.0' }), /on release\/1\.2\.0/)
})
