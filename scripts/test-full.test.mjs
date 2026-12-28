import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describe } from './test-full.mjs'

const run = { status: 'completed', conclusion: 'failure', headSha: '0123456789ab', createdAt: '2026-12-28T12:00:00Z', url: 'https://x/1' }
test('a run says how it ended, or that it goes on, or that there is none', () => {
  assert.equal(describe('e2e', run), 'e2e: failure, 012345678, 2026-12-28T12:00:00Z\n  https://x/1')
  assert.match(describe('e2e', { ...run, status: 'in_progress', conclusion: '' }), /^e2e: in progress,/)
  assert.equal(describe('e2e', undefined), 'e2e: no run yet')
})
