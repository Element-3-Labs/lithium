import { describe, expect, it } from 'vitest'
import { feedbackPlatform, sendFeedback } from '@/lib/feedback'

describe('feedbackPlatform', () => {
  it.each([
    [null, '', 'Web browser'],
    [{ platform: 'desktop', tv: false }, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macOS'],
    [{ platform: 'desktop', tv: false }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows'],
    [{ platform: 'desktop', tv: false }, 'Mozilla/5.0 (X11; Linux x86_64)', 'Linux'],
    [{ platform: 'android', tv: true }, 'Mozilla/5.0 (Linux; Android 11; AFTKA Build/RS8101)', 'Fire TV'],
    [{ platform: 'android', tv: true }, 'Mozilla/5.0 (Linux; Android 12; Chromecast)', 'Android TV / Google TV'],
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

describe('sendFeedback', () => {
  const answer = (status: number, body?: unknown) => (async () => new Response(body === undefined ? null : JSON.stringify(body), { status })) as typeof fetch

  it('posts the message as JSON to lithium.stream', async () => {
    let seen: [string, RequestInit] | null = null
    const ok = (async (url: string, init: RequestInit) => ((seen = [url, init]), new Response('{"ok":true}'))) as unknown as typeof fetch
    expect(await sendFeedback({ kind: 'feature', title: 'Lyrics' }, ok)).toBeNull()
    expect(seen![0]).toBe('https://lithium.stream/api/app-feedback')
    expect(JSON.parse(seen![1].body as string)).toEqual({ kind: 'feature', title: 'Lyrics' })
  })

  it('shows the endpoint’s reason: a field to fix, or the hourly limit', async () => {
    expect(await sendFeedback({}, answer(400, { error: 'Choose where it happened.' }))).toBe('Choose where it happened.')
    expect(await sendFeedback({}, answer(429, { error: 'You sent several messages in a short time. Please try again later.' }))).toContain('try again later')
  })

  it('falls back when the answer has no reason, and when offline', async () => {
    expect(await sendFeedback({}, answer(500))).toBe('Something went wrong. Please try again.')
    const offline = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
    expect(await sendFeedback({}, offline)).toContain('Check your connection')
  })
})
