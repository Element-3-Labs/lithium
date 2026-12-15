import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { method: string; path: string; body?: unknown }[] = []
const reply = (data: unknown) => Promise.resolve({ data, response: new Response('{}') })
vi.mock('@/lib/servers', async () => {
  const { createStore } = await import('@/lib/store')
  const client = Object.fromEntries(
    ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((method) => [
      method,
      (path: string, init?: { body?: unknown }) => {
        calls.push({ method, path, body: init?.body })
        return reply(path === '/api/v1/playlists' ? { id: 9 } : path === '/api/v1/assistant' ? { reply: 'Here you go', sections: [], actions: [] } : {})
      },
    ]),
  )
  return { servers: createStore([]), api: () => client, activeKey: () => 'a', entry: () => undefined }
})
vi.mock('@/lib/queue', () => ({ playableOf: vi.fn(async (_s: string, of: { item: number }) => [{ key: String(of.item) }]), playNow: vi.fn(), addToQueue: vi.fn(), shufflePlay: vi.fn(), startRadio: vi.fn(), queue: { get: () => null } }))

const { runAction, ask, conversation, newConversation, assistantOpen } = await import('@/lib/assistant')
const queue = await import('@/lib/queue')

const item = (id: number, kind: string) => ({ id, kind, title: `T${id}` }) as never
const action = (a: object) => ({ label: '', item_ids: [], ...a }) as never

describe('assistant buttons', () => {
  beforeEach(() => {
    calls.length = 0
    vi.clearAllMocks()
  })

  it('plays a film on its page, and queues music', async () => {
    const navigate = vi.fn()
    await runAction(action({ kind: 'play', item_ids: [1, 2] }), [item(1, 'movie'), item(2, 'album')], 'a', navigate)
    expect(navigate).toHaveBeenCalledWith('/title/s-a-1?do=play')
    await runAction(action({ kind: 'queue', item_ids: [1, 2] }), [item(1, 'movie'), item(2, 'album')], 'a', navigate)
    expect(queue.addToQueue).toHaveBeenCalledWith([{ key: '2' }])
  })

  it('saves a playlist with only the titles the answer showed', async () => {
    await runAction(action({ kind: 'save_playlist', name: 'Calm', item_ids: [3, 99] }), [item(3, 'track')], 'a', vi.fn())
    expect(calls).toEqual([
      { method: 'POST', path: '/api/v1/playlists', body: { name: 'Calm' } },
      { method: 'POST', path: '/api/v1/playlists/{id}/items', body: { item_ids: [3] } },
    ])
  })

  it('requests and rematches through their own endpoints', async () => {
    await runAction(action({ kind: 'request', media: 'show', provider_id: '42' }), [], 'a', vi.fn())
    await runAction(action({ kind: 'rematch', item_ids: [5], provider_id: '603' }), [], 'a', vi.fn())
    expect(calls).toEqual([
      { method: 'POST', path: '/api/v1/requests', body: { kind: 'show', provider_id: '42' } },
      { method: 'PUT', path: '/api/v1/items/{id}/metadata/match', body: { provider_id: '603' } },
    ])
  })
})

describe('asking', () => {
  it('sends the conversation so far and keeps the answer', async () => {
    newConversation()
    await ask('a horror movie')
    await ask('older ones')
    expect(assistantOpen.get()).toBe(true)
    const last = calls.filter((c) => c.path === '/api/v1/assistant').at(-1)!.body as { messages: unknown }
    expect(last.messages).toEqual([
      { role: 'user', text: 'a horror movie' },
      { role: 'assistant', text: 'Here you go' },
      { role: 'user', text: 'older ones' },
    ])
    expect(conversation.get().exchanges.map((e) => e.answer?.reply)).toEqual(['Here you go', 'Here you go'])
  })
})
