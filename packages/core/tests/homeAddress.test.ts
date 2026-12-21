import { describe, expect, it, vi } from 'vitest'
import { findHome, healthKey } from '../src/homeAddress'

const PUBLIC = 'https://media.example.com'
const HOME = 'http://192.168.1.20:8730'
const says = (url: string | null) => () => Promise.resolve(url)
const answers = (keys: Record<string, string>) => (base: string) => Promise.resolve(keys[base] ?? null)
const down = () => Promise.reject(new Error('no answer'))

describe('findHome', () => {
  it('switches to the home address when the same server answers there', async () => {
    expect(await findHome({ key: 'k', url: PUBLIC }, says(HOME), answers({ [HOME]: 'k' }))).toEqual({ url: HOME, address: PUBLIC, home: HOME })
  })

  it('changes nothing once at home', async () => {
    expect(await findHome({ key: 'k', url: HOME, address: PUBLIC, home: HOME }, says(HOME), answers({ [HOME]: 'k' }))).toBeNull()
  })

  it('goes back to the given address away from home, remembering the home one', async () => {
    expect(await findHome({ key: 'k', url: HOME, address: PUBLIC, home: HOME }, down, answers({}))).toEqual({ url: PUBLIC, address: undefined })
    expect(await findHome({ key: 'k', url: PUBLIC }, says(HOME), answers({}))).toEqual({ home: HOME })
  })

  it('tries the remembered address before asking (a router that drops traffic to its own public address)', async () => {
    vi.useFakeTimers()
    const never = () => new Promise<string | null>(() => {})
    const found = findHome({ key: 'k', url: PUBLIC, home: HOME }, never, answers({ [HOME]: 'k' }))
    await vi.advanceTimersByTimeAsync(3000)
    expect(await found).toEqual({ url: HOME, address: PUBLIC, home: HOME })
    vi.useRealTimers()
  })

  it('takes the address the server gives now over the learned one (an admin changed it)', async () => {
    const SET = 'http://nas.home:8730'
    expect(await findHome({ key: 'k', url: PUBLIC, home: HOME }, says(SET), answers({ [HOME]: 'k', [SET]: 'k' }))).toEqual({ url: SET, address: PUBLIC, home: SET })
  })

  it('learns a new home address when the remembered one stopped answering', async () => {
    const NEW = 'http://192.168.1.30:8730'
    expect(await findHome({ key: 'k', url: PUBLIC, home: HOME }, says(NEW), answers({ [NEW]: 'k' }))).toEqual({ url: NEW, address: PUBLIC, home: NEW })
  })

  it('ignores another server answering at that address', async () => {
    expect(await findHome({ key: 'k', url: PUBLIC }, says(HOME), answers({ [HOME]: 'other' }))).toEqual({ home: HOME })
  })

  it('tries the remembered address when the given one does not answer', async () => {
    expect(await findHome({ key: 'k', url: PUBLIC, home: HOME }, down, answers({ [HOME]: 'k' }))).toEqual({ url: HOME, address: PUBLIC, home: HOME })
  })

  it('does nothing when the server is reached at its home address already, or has none', async () => {
    expect(await findHome({ key: 'k', url: HOME }, says(HOME), answers({ [HOME]: 'k' }))).toBeNull()
    expect(await findHome({ key: 'k', url: PUBLIC }, says(null), answers({}))).toBeNull()
    expect(await findHome({ key: 'k', url: 'http://127.0.0.1:8730' }, says(HOME), answers({ [HOME]: 'k' }))).toBeNull()
  })
})

describe('healthKey', () => {
  it('reads the key, or null for anything else', async () => {
    const reply = (status: number, body: unknown) => (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as typeof fetch
    expect(await healthKey(HOME, reply(200, { public_key: 'k' }))).toBe('k')
    expect(await healthKey(HOME, reply(500, { public_key: 'k' }))).toBeNull()
    expect(await healthKey(HOME, reply(200, {}))).toBeNull()
    expect(await healthKey(HOME, (() => Promise.reject(new Error('x'))) as typeof fetch)).toBeNull()
  })
})
