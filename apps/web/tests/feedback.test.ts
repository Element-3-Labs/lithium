import { describe, expect, it } from 'vitest'
import { feedbackPlatform } from '@/lib/feedback'

describe('feedbackPlatform', () => {
  it.each([
    [null, '', 'Web browser'],
    [{ platform: 'desktop', tv: false }, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macOS'],
    [{ platform: 'desktop', tv: false }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows'],
    [{ platform: 'desktop', tv: false }, 'Mozilla/5.0 (X11; Linux x86_64)', 'Linux'],
    [{ platform: 'android', tv: true }, 'Mozilla/5.0 (Linux; Android 11; AFTKA Build/RS8101)', 'Fire TV'],
    [{ platform: 'android', tv: true }, 'Mozilla/5.0 (Linux; Android 12; Chromecast)', 'Android TV / Google TV'],
    [{ platform: 'android', tv: false }, 'Mozilla/5.0 (Linux; Android 15; Pixel 9)', 'Android phone / tablet'],
    [{ platform: 'ios', tv: false }, '', 'iPhone / iPad'],
    [{ platform: 'tizen', tv: true }, '', 'Samsung TV'],
    [{ platform: 'webos', tv: true }, '', 'LG TV'],
    [{ platform: 'xbox', tv: true }, '', 'Xbox'],
  ] as const)('%o, %s → %s', (shell, ua, expected) => {
    expect(feedbackPlatform(shell, ua)).toBe(expected)
  })

  it('knows the app version', () => {
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+/)
  })
})
