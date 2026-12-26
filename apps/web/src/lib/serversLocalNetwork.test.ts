import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectLocalNetwork, explanation, type LocalNetworkState } from './localNetwork'
import { reachable } from './reachability'
import { api, NOT_ALLOWED, probeServer, putServer } from './servers'

const user = { id: 1, username: 'alex' } as never
const home = { key: 'home', url: 'http://192.168.1.20:8730', name: 'Home', token: 't', user }
const remote = { key: 'remote', url: 'https://lithium.example.com', name: 'Away', token: 't', user }

function port(state: LocalNetworkState) {
  return { state: vi.fn(async () => state), request: vi.fn(async () => state), openSettings: vi.fn(async () => {}), onChange: () => {} }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

describe('servers on the local network', () => {
  const fetch = vi.fn(async () => new Response('{"status":"ok"}', { headers: { 'content-type': 'application/json' } }))
  beforeEach(() => {
    vi.stubGlobal('fetch', fetch)
    fetch.mockClear()
    putServer(home)
    putServer(remote)
  })
  afterEach(async () => {
    // Before the real fetch is back: becoming allowed asks the servers at home.
    connectLocalNetwork(null)
    await settle()
    vi.unstubAllGlobals()
  })

  it('waits for the answer before reaching a server at home', async () => {
    connectLocalNetwork(port('prompt'))
    const call = api('home').GET('/api/v1/health')
    for (let i = 0; i < 20 && !explanation.get(); i++) await settle()
    expect(explanation.get()).not.toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    explanation.get()!(false)
    await expect(call).rejects.toThrow(NOT_ALLOWED)
    expect(fetch).not.toHaveBeenCalled()
    expect(reachable.get().home).toBe(false)
  })

  it('reaches a server on the internet without asking', async () => {
    connectLocalNetwork(port('prompt'))
    await api('remote').GET('/api/v1/health')
    expect(fetch).toHaveBeenCalledOnce()
    expect(explanation.get()).toBeNull()
  })

  it('asks a server at home again once allowed, and reaches it', async () => {
    connectLocalNetwork(port('granted'))
    await settle()
    // Becoming allowed checks the servers at home at once.
    expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ url: 'http://192.168.1.20:8730/api/v1/health' }), undefined)
    fetch.mockClear()
    await api('home').GET('/api/v1/health')
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('doesn’t probe a typed home address while refused', async () => {
    connectLocalNetwork(port('denied'))
    await settle()
    await expect(probeServer('http://192.168.1.30:8730')).rejects.toThrow(NOT_ALLOWED)
    expect(fetch).not.toHaveBeenCalled()
  })
})
