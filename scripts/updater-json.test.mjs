// node --test scripts/updater-json.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changelogNotes, feed } from './updater-json.mjs'

test('lists each platform that has a signature, with its release asset', () => {
  const out = feed('1.2.3', {
    'Lithium-Server_1.2.3_aarch64-apple-darwin.app.tar.gz': 'sig-mac\n',
    'Lithium-Server_1.2.3_x86_64-pc-windows-msvc.msi': 'sig-win',
    'Lithium-Server_1.2.3_x86_64-pc-windows-msvc.dmg': 'not an update bundle',
  }, new Date('2026-12-07T00:00:00Z'))
  assert.equal(out.version, '1.2.3')
  assert.equal(out.pub_date, '2026-12-07T00:00:00.000Z')
  assert.deepEqual(Object.keys(out.platforms).sort(), ['darwin-aarch64', 'windows-x86_64'])
  assert.deepEqual(out.platforms['darwin-aarch64'], {
    signature: 'sig-mac',
    url: 'https://github.com/Element-3-Labs/lithium/releases/download/v1.2.3/Lithium-Server_1.2.3_aarch64-apple-darwin.app.tar.gz',
  })
})

test('refuses a feed with no platform', () => {
  assert.throws(() => feed('1.2.3', {}), /no update signatures/)
})

test("reads a version's notes from the changelog, and nothing for an unknown one", () => {
  const log = '# Changelog\n\nIntro.\n\n## 1.2.3 — 2026-12-08\n\n### New\n- A thing.\n\n## 1.2.0 — 2026-12-01\n\n- Older.\n'
  assert.equal(changelogNotes('1.2.3', log), '### New\n- A thing.')
  assert.equal(changelogNotes('1.2.0', log), '- Older.')
  assert.equal(changelogNotes('1.2', log), null)
})
