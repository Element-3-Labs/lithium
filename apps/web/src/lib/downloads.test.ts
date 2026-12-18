import { describe, expect, it } from 'vitest'
import { downloadTotals, magnetLink } from './downloads'

describe('magnetLink', () => {
  it('names the hash, the name and each tracker, encoded', () => {
    expect(magnetLink('abc123', 'A Film (2024)', ['udp://t.example:80/announce'])).toBe('magnet:?xt=urn:btih:abc123&dn=A%20Film%20(2024)&tr=udp%3A%2F%2Ft.example%3A80%2Fannounce')
    expect(magnetLink('abc123', 'x', [])).toBe('magnet:?xt=urn:btih:abc123&dn=x')
  })
})

describe('downloadTotals', () => {
  const d = (size: number | null, downloaded: number, down: number, extra = {}) => ({ size, downloaded, download_speed: down, upload_speed: 10, state: 'downloading', ...extra })
  it('adds up the size and speeds, and the time left at today’s speed', () => {
    expect(downloadTotals([d(1000, 400, 100), d(500, 0, 50), d(800, 800, 0, { completed_at: 'x', state: 'seeding' })])).toEqual({ count: 3, size: 2300, down: 150, up: 30, seconds: 8 })
  })
  it('has no time left when nothing comes in, nothing is left, or the size is unknown', () => {
    expect(downloadTotals([d(1000, 400, 0)]).seconds).toBeNull()
    expect(downloadTotals([d(1000, 200, 100, { state: 'failed' })]).seconds).toBeNull()
    expect(downloadTotals([d(null, 0, 100)]).seconds).toBeNull()
    expect(downloadTotals([])).toEqual({ count: 0, size: 0, down: 0, up: 0, seconds: null })
  })
})
