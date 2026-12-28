import assert from 'node:assert/strict'
import { test } from 'node:test'
import { needs } from './check.mjs'

test('docs need nothing', () => assert.deepEqual(needs(['docs/PRD.md', 'AGENTS.md', 'openspec/changes/x/tasks.md']), { rust: false, scripts: false, packages: [] }))
test('Rust only for Rust', () => {
  assert.deepEqual(needs(['crates/lithium-server/src/jobs.rs']), { rust: true, scripts: false, packages: [] })
  assert.equal(needs(['.config/nextest.toml']).rust, true)
})
test('packages by folder, with those that read their files', () => {
  assert.deepEqual(needs(['packages/core/src/queue.ts', 'packages/core/src/format.ts']).packages, ['packages/core'])
  assert.deepEqual(needs(['apps/site/src/data/catalog.ts']).packages, ['apps/site', 'apps/web'])
  assert.deepEqual(needs(['crates/lithium-server/src/mcp.rs']), { rust: true, scripts: false, packages: ['apps/site'] })
})
test('a lockfile needs every package', () => assert.equal(needs(['pnpm-lock.yaml', 'apps/web/package.json']).packages, 'all'))
