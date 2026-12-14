import { describe, expect, it } from 'vitest'
import { handle } from '../functions/api/reports/[id]'
import type { Env } from '../functions/lib/env'

const ref = '0b6f3c1e-8a2d-4c5b-9e7f-1a2b3c4d5e6f'
const kv = (data: Record<string, string>) => ({ get: async (k: string) => data[k] ?? null }) as unknown as Env['REPORTS']
const env = { REPORTS_TOKEN: 'secret', REPORTS: kv({ [ref]: '{"app":{"version":"0.6.5"}}' }) } as unknown as Env
const get = (auth?: string, id = ref, e = env) => handle(new Request(`https://lithium.stream/api/reports/${id}`, { headers: auth ? { authorization: auth } : {} }), e, id)

describe('reading a kept report', () => {
  it('gives the report to the secret', async () => {
    const res = await get('Bearer secret')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ app: { version: '0.6.5' } })
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it.each([['no secret', undefined], ['a wrong one', 'Bearer nope'], ['another scheme', 'Basic secret']])('refuses %s, saying nothing of the report', async (_, auth) => {
    expect((await get(auth)).status).toBe(401)
    expect((await get(auth, 'not-a-ref')).status).toBe(401)
  })

  it('refuses everyone when no secret is set', async () => {
    expect((await get('Bearer ', ref, { ...env, REPORTS_TOKEN: '' })).status).toBe(401)
  })

  it('answers 404 for an unknown or malformed reference', async () => {
    expect((await get('Bearer secret', '11111111-2222-4333-8444-555555555555')).status).toBe(404)
    expect((await get('Bearer secret', '../keys')).status).toBe(404)
  })
})
