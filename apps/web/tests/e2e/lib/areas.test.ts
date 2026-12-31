import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
// @ts-expect-error plain JavaScript, run by node as it is
import { AREAS, GUARDS, LOOKS, affected, changedEntries, importers, matches, onlyDeclares, onlyLooks, onlyVersion } from './areas.mjs'
// @ts-expect-error plain JavaScript, run by node as it is
import { allScripts, helpers, named, shard } from './select.mjs'

const dir = join(process.cwd(), 'tests/e2e')
const repo = resolve(process.cwd(), '../..')
const scripts: string[] = allScripts(dir)
const context = { scripts, uses: (name: string) => helpers(dir, name), importedBy: importers(repo) }
const pick = (...changed: string[]) => {
  const found = affected(changed, context)
  return found.all ? 'all' : [...found.scripts.keys()]
}

test('every script belongs to an area, and every line of the areas names scripts and files that exist', () => {
  const named = new Set(Object.values(AREAS as Record<string, string[]>).flat())
  expect(scripts.filter((name) => !named.has(name))).toEqual([])
  expect([...named].filter((name) => !scripts.includes(name))).toEqual([])
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
  expect(Object.keys(AREAS).filter((pattern) => !files.some((file) => matches(pattern, file)))).toEqual([])
})

test('a page runs its scripts, a script itself, a helper the scripts that import it, docs none', () => {
  expect(pick('apps/web/src/pages/calendar.tsx')).toContain('calendar')
  expect(pick('apps/web/src/pages/calendar.tsx')).not.toContain('backups')
  expect(pick('apps/web/src/pages/server/[key]/settings/backups.tsx')).toContain('backups')
  expect(pick('apps/web/tests/e2e/genres.mjs')).toEqual(['genres'])
  expect(pick('apps/web/tests/e2e/lib/videoBench.mjs')).toEqual(['playback-converted', 'playback-direct'])
  expect(pick('docs/PRD.md', 'openspec/specs/x/spec.md', 'crates/lithium-server/tests/it/scan.rs')).toEqual([])
  expect(pick('crates/lithium-server/src/tracking/trakt.rs')).toEqual(['watch-history'])
})

test('a part of the title page runs the scripts that use it; the page, all those that open a title', () => {
  expect(pick('apps/web/src/components/title/SoundsLike.tsx')).toEqual(['music', 'sonic'])
  expect(pick('apps/web/src/components/title/EditMetadataDialog.tsx')).toEqual(['edit-metadata', 'own-artwork'])
  expect(pick('apps/web/src/pages/title/[ref].tsx')).toEqual(expect.arrayContaining(['sonic', 'edit-metadata', 'streaming', 'title-actions']))
})

test('a file with no area takes those of the files that import it', () => {
  // Only the backups page imports it.
  expect(pick('apps/web/src/lib/backups.ts')).toContain('backups')
  expect(pick('apps/web/src/lib/backups.ts')).not.toBe('all')
})

test('the playback benchmarks run for what fetches a stream, not for the rest of the player', () => {
  const benchmarks = ['playback-direct', 'playback-converted', 'playback-audio']
  for (const file of ['crates/lithium-server/src/playback/session.rs', 'crates/lithium-server/src/api/stream.rs', 'packages/core/src/recovery.ts']) expect(pick(file), file).toEqual(expect.arrayContaining(benchmarks))
  for (const file of ['apps/web/src/components/MediaPlayer.tsx', 'apps/web/src/components/QueuePlayer.tsx', 'apps/web/src/components/player/UpNext.tsx', 'packages/core/src/queue.ts']) {
    expect(benchmarks.filter((name) => pick(file).includes(name)), file).toEqual([])
    expect(pick(file), file).toContain('wake-pause')
  }
  expect(pick('apps/web/src/components/MediaPlayer.tsx')).toEqual(expect.arrayContaining(['playback-stuck', 'player-waits']))
})

test('a server file with a line of its own runs that line, not its folder’s; a page runs both', () => {
  expect(pick('crates/lithium-server/src/playback/offline.rs')).toEqual(['downloads', 'offline', 'playback-offline'])
  expect(pick('crates/lithium-server/src/library/move_title.rs')).toEqual(['move-library'])
  expect(pick('crates/lithium-server/src/library/scan.rs')).toContain('matching')
  expect(pick('apps/web/src/pages/server/[key]/settings/backups.tsx')).toEqual(expect.arrayContaining(['backups', 'settings-nav']))
})

test('packages/core and the server are followed to what uses them; only a module nobody uses stays unplaced', () => {
  const by: Map<string, string[]> = context.importedBy
  // By the names it exports, from the index.
  expect(by.get('packages/core/src/thumbhash.ts')).toContain('apps/web/src/lib/image.tsx')
  // `use crate::acquire::{…}`, `crate::acquire::x`, `super::x`.
  expect(by.get('crates/lithium-server/src/acquire/quality.rs')).toEqual(expect.arrayContaining(['crates/lithium-server/src/acquire/decide.rs']))
  expect(by.get('crates/lithium-server/src/loudness.rs')?.length).toBeGreaterThan(0)
  const files = { 'crates/lithium-server/src/new_shared.rs': ['crates/lithium-server/src/tracking/trakt.rs'], 'packages/core/src/newShared.ts': ['apps/web/src/pages/calendar.tsx'], 'crates/lithium-server/src/new_feature.rs': [] }
  const importedBy = new Map([...by, ...Object.entries(files)])
  const found = (file: string) => affected([file], { ...context, importedBy })
  expect([...found('crates/lithium-server/src/new_shared.rs').scripts.keys()]).toEqual(['watch-history'])
  expect([...found('packages/core/src/newShared.ts').scripts.keys()]).toContain('calendar')
  expect(found('crates/lithium-server/src/new_feature.rs').all).toBe('crates/lithium-server/src/new_feature.rs')
})

test('a declared module and the generated API client ask for nothing; the server behind them does', () => {
  expect(pick('packages/api-client/openapi.json', 'packages/api-client/src/schema.d.ts')).toEqual([])
  const before = 'pub mod acquire;\n#[cfg(test)]\nmod fakes;\n\nuse std::path::Path;\n'
  expect(onlyDeclares(before, before.replace('acquire;', 'acquire;\npub(crate) mod brand_new;'))).toBe(true)
  expect(onlyDeclares(before, before.replace('pub mod acquire;\n', ''))).toBe(true)
  for (const after of [before, before.replace('mod fakes;', ''), before.replace('acquire;', 'acquire;\n#[cfg(unix)]\nmod x;'), before.replace('acquire;', 'acquire;\npub use acquire::x as y;'), before.replace('Path;', 'PathBuf;')]) expect(onlyDeclares(before, after), after).toBe(false)
  const lib = 'crates/lithium-server/src/lib.rs'
  const changed = (after: string) => [...affected([lib], { ...context, before: () => before, now: () => after }).scripts.keys()]
  expect(changed(`mod brand_new;\n${before}`)).toEqual([])
  expect(changed(`${before}// more\n`)).toEqual([...GUARDS].sort())
})

test('what is used everywhere runs the guards, and not every script', () => {
  expect(GUARDS.filter((name: string) => !scripts.includes(name))).toEqual([])
  for (const file of ['apps/web/src/router.tsx', 'apps/web/src/lib/session.ts', 'apps/web/src/components/ui/button.tsx', 'apps/web/src/layouts/Default.tsx', 'pnpm-lock.yaml', 'crates/lithium-server/src/auth.rs', 'crates/lithium-server/migrations/9999_new.sql', 'apps/web/tests/e2e/fixture.mjs', 'apps/web/tests/e2e/lib/parallel.mjs']) {
    expect(pick(file), file).toEqual(expect.arrayContaining(GUARDS))
    expect(pick(file), file).not.toContain('calendar')
  }
  // No line of its own, and most pages show it.
  expect(pick('apps/web/src/components/TileBadge.tsx')).toEqual([...GUARDS].sort())
})

test('what the picker can’t place runs every script', () => {
  for (const file of ['crates/lithium-server/src/brand_new.rs', 'apps/web/src/pages/brand-new.tsx', 'apps/web/src/lib/brandNew.ts', 'packages/core/src/brandNew.ts', 'brand-new/file']) expect(pick('docs/PRD.md', file), file).toBe('all')
})

test('a web file that was deleted or moved asks for nothing itself: what imported it does; elsewhere it stays unplaced', () => {
  const gone = (...files: string[]) => affected(files, { ...context, before: () => 'text', now: (file: string) => (file.includes('Gone') ? null : 'other text') })
  expect([...gone('apps/web/src/lib/isGone.ts').scripts.keys()]).toEqual([])
  expect([...gone('apps/web/src/lib/isGone.ts', 'apps/web/src/pages/calendar.tsx').scripts.keys()]).toContain('calendar')
  // Its folder still has a line.
  expect([...gone('apps/web/src/visualizers/vinyl/isGone.ts').scripts.keys()]).toEqual(['vinyl-player'])
  // Still there, never there, or not of the web app.
  for (const file of ['apps/web/src/lib/brandNew.ts', 'brand-new/isGone']) expect(gone(file).all, file).toBe(file)
  expect(affected(['apps/web/src/lib/isGone.ts'], context).all).toBe('apps/web/src/lib/isGone.ts')
})

test('only corners run nothing, only colors the scripts that measure them; a class more or less is no change of looks', () => {
  const before = '<div className="rounded-md bg-surface p-2 text-foreground/80" />'
  expect(onlyLooks(before, before.replace('rounded-md', 'rounded-xl'))).toBe('corners')
  expect(onlyLooks(before, before.replace('bg-surface', 'bg-card').replace('rounded-md', 'rounded-full'))).toBe('colors')
  for (const [from, to] of [['rounded-md ', ''], ['p-2', 'p-4'], ['/80', '/0'], ['bg-surface', 'bg-destructive'], ['<div', '<p'], ['bg-surface', 'hidden']] as [string, string][]) expect(onlyLooks(before, before.replace(from, to)), to).toBeNull()
  expect(onlyLooks('a { border-radius: 4px; }', 'a { border-radius: var(--radius); }')).toBe('corners')
  expect(onlyLooks(':root { --art-bg: #101114; }', ':root { --art-bg: #111; }')).toBe('colors')
  expect(onlyLooks(':root { --danger: #ff6b5e; }', ':root { --danger: #ff0000; }')).toBeNull()

  const file = 'apps/web/src/pages/calendar.tsx'
  const changed = (to: string) => [...affected([file], { ...context, before: () => before, now: () => to }).scripts.keys()]
  expect(changed(before.replace('rounded-md', 'rounded-xl'))).toEqual([])
  expect(changed(before.replace('bg-surface', 'bg-card'))).toEqual(LOOKS)
  expect(changed(before.replace('p-2', 'p-4'))).toContain('calendar')
})

test('scripts are named in full, or by a word', () => {
  expect(named(['music'], scripts)).toEqual(['music'])
  expect(named(['equalizer', 'iphone'], scripts)).toEqual(expect.arrayContaining(['equalizer', 'equalizer-iphone', 'iphone-music']))
  expect(() => named(['music', 'nothing-like-it'], scripts)).toThrow('nothing-like-it')
})

test('a release’s version bump runs nothing; another package’s version does', () => {
  const lock = '[[package]]\nname = "lithium-server"\nversion = "1.0.0"\n[[package]]\nname = "tokio"\nversion = "1.0.0"'
  expect(onlyVersion(lock, lock.replace('1.0.0', '1.0.1'))).toBe(true)
  expect(onlyVersion(lock, lock.replace(/1\.0\.0"$/, '1.0.1"'))).toBe(false)
  expect(onlyVersion(lock, `${lock}\n`)).toBe(false)
})

test('a script’s own lines in run.mjs run that script; the rest of the file runs them all', () => {
  const text = readFileSync(join(dir, 'run.mjs'), 'utf8')
  const edited = text.replace("  voice: golden1,\n", "  voice: { servers: ['blank'] },\n")
  expect(edited).not.toBe(text)
  expect(changedEntries(text, edited)).toEqual(['voice'])
  expect(changedEntries(text, text.replace("const web = join(repo, 'apps/web')", "const web = 'x'"))).toBeNull()
})

test('shards hold every script once, and last about as long', () => {
  const seconds = JSON.parse(readFileSync(join(dir, 'lib/durations.json'), 'utf8')) as Record<string, number>
  const shards: string[][] = Array.from({ length: 8 }, (_, i) => shard(scripts, seconds, i, 8))
  expect(shards.flat().sort()).toEqual(scripts)
  const totals = shards.map((names) => names.reduce((sum, name) => sum + (seconds[name] ?? 60), 0))
  expect(Math.max(...totals) - Math.min(...totals)).toBeLessThan(120)
})
