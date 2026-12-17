import { expect, test } from 'vitest'
import { copyLabel, copyPlanLine, copyStatus } from '../src/linkedCopies'

const copy = { state: 'running' as const, error: null, size: 4_000_000_000, received: 1_000_000_000, files: 4, files_done: 1, library: 'Music' }

test('a download from a linked server says where it is', () => {
  expect(copyStatus(copy)).toMatch(/^25% · .* · 1 of 4 files$/)
  expect(copyStatus({ ...copy, state: 'failed', error: 'Den no longer shares this file' })).toBe('Failed: Den no longer shares this file')
  expect(copyStatus({ ...copy, state: 'waiting', error: 'Den can’t be reached now' })).toMatch(/^Den can’t be reached now\. It goes on by itself · 25%/)
})

test('its button starts it, then follows it', () => {
  expect(copyLabel('Claudy')).toBe('Download to Claudy')
  expect(copyLabel('Claudy', copy)).toBe('Downloading to Claudy · 25%')
  expect(copyLabel('Claudy', { ...copy, size: 0 })).toBe('Downloading to Claudy · 0%')
  expect(copyLabel('Claudy', { ...copy, state: 'done' })).toBe('Download to Claudy')
})

test('what would come counts songs, episodes or videos', () => {
  const plan = { servers: ['Den'], files: 1, size: 480_000_000 }
  expect(copyPlanLine({ ...plan, files: 12 }, 'album')).toMatch(/^From Den · 12 songs · /)
  expect(copyPlanLine(plan, 'video')).toMatch(/^From Den · 1 video · /)
})
