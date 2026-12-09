import { describe, expect, it } from 'vitest'
import { sendFeedback } from '../src/feedback'

describe('sendFeedback', () => {
  const answer = (status: number, body?: unknown) => (async () => new Response(body === undefined ? null : JSON.stringify(body), { status })) as typeof fetch

  it('posts the message as JSON to lithium.stream', async () => {
    let seen: [string, RequestInit] | null = null
    const ok = (async (url: string, init: RequestInit) => ((seen = [url, init]), new Response('{"ok":true}'))) as unknown as typeof fetch
    expect(await sendFeedback({ kind: 'feature', title: 'Lyrics' }, ok)).toEqual({})
    expect(seen![0]).toBe('https://lithium.stream/api/app-feedback')
    expect(JSON.parse(seen![1].body as string)).toEqual({ kind: 'feature', title: 'Lyrics' })
  })

  it('shows the endpoint’s reason: a field to fix, or the hourly limit', async () => {
    expect(await sendFeedback({}, answer(400, { error: 'Choose where it happened.' }))).toEqual({ error: 'Choose where it happened.' })
    expect(await sendFeedback({}, answer(429, { error: 'You sent several messages in a short time. Please try again later.' }))).toEqual({ error: 'You sent several messages in a short time. Please try again later.' })
  })

  it('falls back when the answer has no reason, and when offline', async () => {
    expect(await sendFeedback({}, answer(500))).toEqual({ error: 'Something went wrong. Please try again.' })
    const offline = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
    expect(await sendFeedback({}, offline)).toEqual({ error: 'Couldn’t send. Check your connection and try again.' })
  })

  it('returns the GitHub issue the message became, and only a github.com link', async () => {
    const url = 'https://github.com/Element-3-Labs/lithium/issues/42'
    expect(await sendFeedback({}, answer(200, { ok: true, issue: { number: 42, url } }))).toEqual({ issue: { number: 42, url } })
    expect(await sendFeedback({}, answer(200, { ok: true, issue: { number: 42, url: 'javascript:alert(1)' } }))).toEqual({})
  })
})
