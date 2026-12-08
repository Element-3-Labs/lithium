import { beforeEach, describe, expect, it, vi } from 'vitest'

const answers: Record<string, () => Promise<unknown>> = {}
vi.mock('@/lib/servers', async () => {
  const { createStore } = await import('@/lib/store')
  return {
    servers: createStore([{ key: 'a', url: 'http://a', name: 'A', token: 't', user: { id: 1 } }]),
    api: (key: string) => ({ GET: () => answers[key]!() }),
    inUse: (s: { user: unknown; disabled?: boolean }) => !!s.user && !s.disabled,
  }
})

const { libraries, refreshLibraries } = await import('@/lib/libraries')

const library = { id: 7, name: 'Movies', kind: 'movie', stats: {} }

describe('libraries cache', () => {
  beforeEach(() => {
    localStorage.clear()
    libraries.list.set([])
  })

  it('lists a server that is down at startup from its cached libraries', async () => {
    answers.a = async () => ({ data: [library], response: new Response('[]') })
    await refreshLibraries()
    expect(libraries.list.get().map((l) => l.name)).toEqual(['Movies'])

    libraries.list.set([]) // a new startup
    answers.a = () => Promise.reject(new TypeError('Failed to fetch'))
    await refreshLibraries()
    expect(libraries.list.get()).toMatchObject([{ server: 'a', id: 7, name: 'Movies' }])
  })
})
