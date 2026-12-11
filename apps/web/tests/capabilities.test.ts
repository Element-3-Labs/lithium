import { expect, it, vi } from 'vitest'

it('an iPhone asks for its FLAC converted: Safari there seeks in FLAC files by guesswork', async () => {
  Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)', configurable: true })
  Object.defineProperty(navigator, 'vendor', { value: 'Apple Computer, Inc.', configurable: true })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
  const { appleMobile, browserCapabilities } = await import('../src/lib/capabilities')
  expect(appleMobile).toBe(true)
  const caps = browserCapabilities()
  expect(caps.containers).not.toContain('flac')
  expect(caps.audio_codecs).not.toContain('flac')
  expect(caps.audio_codecs).toContain('aac')
})
