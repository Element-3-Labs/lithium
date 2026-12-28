import { beforeEach, expect, test, vi } from 'vitest'

const calls: { method: string; path: string; body?: unknown; answer: (data: unknown) => void }[] = []
const call = (method: string) => (path: string, options?: { body?: unknown }) =>
  new Promise((resolve) => calls.push({ method, path, body: options?.body, answer: (data) => resolve({ data, response: new Response() }) }))
vi.mock('@/lib/servers', async (original) => ({ ...(await original<object>()), api: () => ({ GET: call('GET'), POST: call('POST'), DELETE: call('DELETE') }) }))

const { builtinEntry, builtins, loadBuiltins, toggleBuiltin } = await import('./playlists')
const list = (...items: number[]) => ({ id: 5, entries: items.map((item_id) => ({ item_id, entry_id: item_id * 10 })) })
const favorites = () => calls.filter((c) => c.method === 'GET' && c.path.includes('builtin'))
const settle = () => new Promise((r) => setTimeout(r))

beforeEach(() => {
  calls.length = 0
  builtins.set({})
})

test('♥ pressed before Favorites came adds the title once they do', async () => {
  void toggleBuiltin('a', 'favorites', 7)
  favorites()[0]!.answer(list())
  await settle()
  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ item_ids: [7] })
})

test('an older answer that comes late doesn’t undo a newer one', async () => {
  loadBuiltins('b')
  loadBuiltins('b')
  const [older, , newer] = favorites()
  newer!.answer(list(7))
  await settle()
  older!.answer(list())
  await settle()
  expect(builtinEntry('b', 'favorites', 7)).toBeTruthy()
})
