import { afterEach, describe, expect, it, vi } from 'vitest'
import { isNewer, latestVersion } from './latestRelease'

describe('isNewer', () => {
  it('compares each part as a number', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true)
    expect(isNewer('0.5.2', '0.5.2')).toBe(false)
    expect(isNewer('0.5.1', '0.5.2')).toBe(false)
    expect(isNewer('v1.0.0', '0.9.0')).toBe(true)
  })
  it('never calls an odd version newer', () => {
    expect(isNewer('ffmpeg-9.1-2', '0.5.2')).toBe(false)
    expect(isNewer('0.6.0', 'dev')).toBe(false)
  })
})

describe('latestVersion', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

  it('picks the highest published app release, skipping drafts, pre-releases and FFmpeg', async () => {
    answer([
      { tag_name: 'v0.7.0', draft: true, prerelease: false },
      { tag_name: 'ffmpeg-9.1-2', draft: false, prerelease: false },
      { tag_name: 'v0.6.1', draft: false, prerelease: true },
      { tag_name: 'v0.5.2', draft: false, prerelease: false },
      { tag_name: 'v0.6.0', draft: false, prerelease: false },
    ])
    expect(await latestVersion()).toBe('0.6.0')
  })
  it('is null when nothing is published', async () => {
    answer([])
    expect(await latestVersion()).toBeNull()
  })
  it('throws when GitHub refuses', async () => {
    answer({}, 403)
    await expect(latestVersion()).rejects.toThrow('too many checks')
  })
})
