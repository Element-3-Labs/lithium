import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { APPS, due } from './e2e-nightly.mjs'

test('only the apps whose code changed since their last run', () => {
  const last = { a: '1', b: 'old' }
  assert.deepEqual(due({ a: {}, b: {}, c: {} }, (name) => ({ a: '1', b: '2', c: '3' })[name], (name) => last[name] ?? ''), ['b', 'c'])
})

test('its scripts exist', () => {
  for (const name of Object.values(APPS).flatMap((app) => app.scripts)) assert.ok(existsSync(new URL(`../apps/web/tests/e2e/${name}.mjs`, import.meta.url)), name)
})
