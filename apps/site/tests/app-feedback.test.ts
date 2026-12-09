import { describe, expect, it, vi } from 'vitest'
import { handle, onRequestOptions } from '../functions/api/app-feedback'
import type { Env } from '../functions/lib/env'
import { LIMIT } from '../functions/lib/limit'

const issue = { kind: 'issue', what: 'The TV app freezes', steps: '', platform: 'LG TV', version: '0.2.0', email: '' }

function cache() {
  const store = new Map<string, string>()
  return {
    match: async (k: RequestInfo | URL) => (store.has(String(k)) ? new Response(store.get(String(k))) : undefined),
    put: async (k: RequestInfo | URL, r: Response) => void store.set(String(k), await r.text()),
  }
}

function mailer(status = 204) {
  const sent: { subject: string }[] = []
  const env = { MAILER: { fetch: async (_: string, init: RequestInit) => (sent.push(JSON.parse(init.body as string)), new Response(null, { status })) } } as unknown as Env
  return { env, sent }
}

const post = (body: unknown, ip = '203.0.113.7') =>
  new Request('https://lithium.stream/api/app-feedback', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) })

describe('POST /api/app-feedback', () => {
  it('emails a valid message marked as from the app, with CORS', async () => {
    const { env, sent } = mailer()
    const res = await handle(post(issue), env, cache())
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(sent[0]!.subject).toBe('[App] [Issue] LG TV: The TV app freezes')
  })

  it('returns the GitHub issue, with CORS, when the sender asked to post it', async () => {
    const { env } = mailer()
    env.GITHUB_ISSUES_TOKEN = 'tok'
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ number: 7, html_url: 'https://github.com/Element-3-Labs/lithium/issues/7' }), { status: 201 }))
    try {
      const res = await handle(post({ ...issue, github: true }), env, cache())
      expect(res.headers.get('access-control-allow-origin')).toBe('*')
      expect(await res.json()).toEqual({ ok: true, issue: { number: 7, url: 'https://github.com/Element-3-Labs/lithium/issues/7' } })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('refuses an invalid message with the field to fix, and sends nothing', async () => {
    const { env, sent } = mailer()
    const res = await handle(post({ ...issue, platform: '' }), env, cache())
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toBe('Choose where it happened.')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(sent).toHaveLength(0)
  })

  it(`refuses the message after ${LIMIT} in an hour`, async () => {
    const { env, sent } = mailer()
    const c = cache()
    for (let i = 0; i < LIMIT; i++) expect((await handle(post(issue), env, c)).status).toBe(200)
    expect((await handle(post(issue), env, c)).status).toBe(429)
    expect(sent).toHaveLength(LIMIT)
  })

  it('says it was not sent when the mailer fails', async () => {
    expect((await handle(post(issue), mailer(500).env, cache())).status).toBe(502)
  })

  it('refuses a body that is not JSON', async () => {
    const req = new Request('https://lithium.stream/api/app-feedback', { method: 'POST', body: 'nope' })
    expect((await handle(req, mailer().env, cache())).status).toBe(400)
  })
})

describe('OPTIONS /api/app-feedback', () => {
  it('allows a JSON POST from any origin', async () => {
    const res = await (onRequestOptions as () => Promise<Response>)()
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(res.headers.get('access-control-allow-methods')).toBe('POST')
    expect(res.headers.get('access-control-allow-headers')).toBe('content-type')
  })
})
