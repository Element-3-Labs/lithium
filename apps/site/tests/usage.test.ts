import { describe, expect, it } from 'vitest'
import { checkUsage, handle, USAGE } from '../functions/api/usage'
import type { Env } from '../functions/lib/env'

const day = { version: '0.9.4', os: 'linux', install: 'docker', first_this_week: false, first_this_month: false, apps_tv: 1, apps_desktop: 0, apps_phone: 2, apps_tablet: 0, apps_browser: 1, apps_other: 0, apps_total: 4 }
const month = { ...day, first_this_week: true, first_this_month: true, apps_month_tv: 2, apps_month_desktop: 1, apps_month_phone: 2, apps_month_tablet: 1, apps_month_browser: 3, apps_month_other: 0, apps_month_total: 9 }

function cache() {
  const store = new Map<string, string>()
  return {
    store,
    match: async (k: RequestInfo | URL) => (store.has(String(k)) ? new Response(store.get(String(k))) : undefined),
    put: async (k: RequestInfo | URL, r: Response) => void store.set(String(k), await r.text()),
  }
}

function posthog(status = 200) {
  const sent: { url: string; body: Record<string, unknown> }[] = []
  const send = (async (url: string, init: RequestInit) => (sent.push({ url, body: JSON.parse(init.body as string) }), new Response('{}', { status }))) as unknown as typeof fetch
  return { send, sent }
}

const post = (body: unknown, { ip = '203.0.113.7', country }: { ip?: string; country?: string } = {}) => {
  const req = new Request('https://lithium.stream/api/usage', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  if (country) Object.defineProperty(req, 'cf', { value: { country } })
  return req
}
const env = { POSTHOG_USAGE_KEY: 'phc_test' } as Env

describe('checkUsage', () => {
  it('accepts a day’s count and a month’s first', () => {
    expect(checkUsage(day)).toEqual(day)
    expect(checkUsage(month)).toEqual(month)
    expect(checkUsage({ ...day, version: '1.0.0-beta.2' })).not.toBeNull()
  })

  it.each<[string, unknown]>([
    ['an unknown key', { ...day, server_id: 'abc' }],
    ['a missing key', Object.fromEntries(Object.entries(day).filter(([k]) => k !== 'apps_tv'))],
    ['month numbers without first_this_month', { ...day, apps_month_tv: 1 }],
    ['first_this_month without the month numbers', { ...day, first_this_month: true }],
    ['a fraction', { ...day, apps_tv: 1.5 }],
    ['a negative count', { ...day, apps_tv: -1 }],
    ['a count over 100000', { ...day, apps_total: 100_001 }],
    ['a count as text', { ...day, apps_tv: '1' }],
    ['a bad version', { ...day, version: 'v1' }],
    ['an unknown os', { ...day, os: 'freebsd' }],
    ['an unknown install', { ...day, install: 'snap' }],
    ['a flag as text', { ...day, first_this_week: 'true' }],
    ['a list', [day]],
  ])('refuses %s', (_, body) => {
    expect(checkUsage(body)).toBeNull()
  })
})

describe('POST /api/usage', () => {
  it('forwards a personless event with the country and no IP', async () => {
    const { send, sent } = posthog()
    const res = await handle(post(month, { country: 'FR' }), env, cache(), send)
    expect(res.status).toBe(204)
    expect(sent).toHaveLength(1)
    const { url, body } = sent[0]!
    expect(url).toBe('https://eu.i.posthog.com/i/v0/e/')
    expect(body.api_key).toBe('phc_test')
    expect(body.event).toBe('server_active')
    expect(body.distinct_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(body.properties).toEqual({ ...month, country: 'FR', $geoip_country_code: 'FR', $process_person_profile: false, $geoip_disable: true, $ip: null })
    expect(JSON.stringify(body)).not.toContain('203.0.113.7')
  })

  it('gives each event its own distinct id, and leaves the country out when unknown', async () => {
    const { send, sent } = posthog()
    await handle(post(day), env, cache(), send)
    await handle(post(day, { country: 'XX' }), env, cache(), send)
    expect(sent[0]!.body.distinct_id).not.toBe(sent[1]!.body.distinct_id)
    for (const { body } of sent) {
      expect(body.properties).not.toHaveProperty('country')
      expect(body.properties).not.toHaveProperty('$geoip_country_code')
    }
  })

  it('refuses what isn’t a count, forwarding nothing', async () => {
    const { send, sent } = posthog()
    expect((await handle(post('{nope'), env, cache(), send)).status).toBe(400)
    expect((await handle(post({ ...day, name: 'Den' }), env, cache(), send)).status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it(`takes ${USAGE.limit} counts an hour from one address`, async () => {
    const { send, sent } = posthog()
    const c = cache()
    for (let i = 0; i < USAGE.limit; i++) expect((await handle(post(day), env, c, send)).status).toBe(204)
    expect((await handle(post(day), env, c, send)).status).toBe(429)
    expect((await handle(post(day, { ip: '198.51.100.1' }), env, c, send)).status).toBe(204)
    expect(sent).toHaveLength(USAGE.limit + 1)
    expect([...c.store.keys()].join()).not.toContain('203.0.113.7')
  })

  it('accepts and drops counts without a key', async () => {
    const { send, sent } = posthog()
    expect((await handle(post(day), {} as Env, cache(), send)).status).toBe(204)
    expect(sent).toHaveLength(0)
  })

  it('says so when PostHog fails, so the server tries again', async () => {
    const { send } = posthog(500)
    expect((await handle(post(day), env, cache(), send)).status).toBe(502)
  })
})
