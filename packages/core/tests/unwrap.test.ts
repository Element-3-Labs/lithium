import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, setUnauthorizedHandler, unwrap } from '../src/api'

const refused = () => Promise.resolve({ error: { detail: 'unknown token' }, response: new Response(null, { status: 401 }) })

describe('unwrap', () => {
  afterEach(() => setUnauthorizedHandler(undefined))

  it('signs out on a refused session, but not on a refused household token', async () => {
    const calls: string[] = []
    setUnauthorizedHandler((url) => void calls.push(url))
    await expect(unwrap(refused())).rejects.toBeInstanceOf(ApiError)
    expect(calls).toHaveLength(1)
    await expect(unwrap(refused(), false)).rejects.toMatchObject({ status: 401 })
    expect(calls).toHaveLength(1)
  })
})
