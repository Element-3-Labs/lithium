import { beforeEach, describe, expect, it, vi } from 'vitest'
import { askAgain, blockedFor, connectLocalNetwork, ensureLocalNetwork, explanation, isLocalAddress, localNetwork, type LocalNetworkPort, type LocalNetworkState } from './localNetwork'

describe('isLocalAddress', () => {
  it.each([
    'http://192.168.1.20:8730',
    'http://10.0.0.5',
    'http://172.16.0.1',
    'http://172.31.255.1',
    'http://169.254.10.10',
    'http://127.0.0.1:8730',
    'http://localhost:8730',
    'http://[fe80::1]:8730',
    'http://[fd12:3456::1]',
    'http://nas.local:8730',
    'http://nas:8730',
  ])('%s is local', (url) => expect(isLocalAddress(url)).toBe(true))

  it.each(['https://lithium.example.com', 'http://172.32.0.1', 'http://8.8.8.8', 'http://[2001:db8::1]', 'lithium://abc', 'not a url', ''])('%s is not', (url) => expect(isLocalAddress(url)).toBe(false))
})

/** A stand-in for the Android app: answers `state`, and `request` with what the person picks. */
function fakePort(initial: LocalNetworkState, picks: LocalNetworkState = 'granted') {
  let state = initial
  const listeners: ((s: LocalNetworkState) => void)[] = []
  const port = {
    state: vi.fn(async () => state),
    request: vi.fn(async () => (state = picks)),
    openSettings: vi.fn(async () => {}),
    onChange: (listener: (s: LocalNetworkState) => void) => void listeners.push(listener),
    /** Android's settings changed it while the app was away. */
    change: (next: LocalNetworkState) => listeners.forEach((l) => l((state = next))),
  }
  return port satisfies LocalNetworkPort
}

const settle = () => new Promise((r) => setTimeout(r, 0))
/** Answers the explanation once it opens. */
async function answerExplanation(go: boolean) {
  for (let i = 0; i < 20 && !explanation.get(); i++) await settle()
  explanation.get()!(go)
}

describe('ensureLocalNetwork', () => {
  beforeEach(() => connectLocalNetwork(null))

  it('lets everything through outside the Android app', async () => {
    expect(await ensureLocalNetwork()).toBe(true)
    expect(localNetwork.get()).toBe('granted')
  })

  it('asks nothing when already allowed', async () => {
    const port = fakePort('granted')
    connectLocalNetwork(port)
    expect(await ensureLocalNetwork()).toBe(true)
    expect(port.request).not.toHaveBeenCalled()
    expect(explanation.get()).toBeNull()
  })

  it('explains, then asks Android, when it may ask', async () => {
    const port = fakePort('prompt', 'granted')
    connectLocalNetwork(port)
    const allowed = ensureLocalNetwork()
    await answerExplanation(true)
    expect(await allowed).toBe(true)
    expect(port.request).toHaveBeenCalledOnce()
    expect(localNetwork.get()).toBe('granted')
  })

  it('takes Not now as a refusal, without asking Android, until the person asks again', async () => {
    const port = fakePort('prompt')
    connectLocalNetwork(port)
    const allowed = ensureLocalNetwork()
    await answerExplanation(false)
    expect(await allowed).toBe(false)
    expect(await ensureLocalNetwork()).toBe(false)
    expect(port.request).not.toHaveBeenCalled()
    expect(blockedFor('http://192.168.1.20:8730', localNetwork.get())).toBe(true)
    expect(blockedFor('https://lithium.example.com', localNetwork.get())).toBe(false)
    expect(await askAgain()).toBe(true)
    expect(port.request).toHaveBeenCalledOnce()
  })

  it('answers no, without a dialog, once refused', async () => {
    const port = fakePort('denied')
    connectLocalNetwork(port)
    expect(await ensureLocalNetwork()).toBe(false)
    expect(explanation.get()).toBeNull()
    expect(port.request).not.toHaveBeenCalled()
  })

  it('opens the settings when Android no longer asks', async () => {
    const port = fakePort('blocked')
    connectLocalNetwork(port)
    expect(await ensureLocalNetwork()).toBe(false)
    expect(await askAgain()).toBe(false)
    expect(port.openSettings).toHaveBeenCalledOnce()
    expect(port.request).not.toHaveBeenCalled()
  })

  it('shares one explanation between calls made meanwhile', async () => {
    const port = fakePort('prompt', 'granted')
    connectLocalNetwork(port)
    const both = Promise.all([ensureLocalNetwork(), ensureLocalNetwork()])
    await answerExplanation(true)
    expect(await both).toEqual([true, true])
    expect(port.request).toHaveBeenCalledOnce()
  })

  it('follows a change made in Android’s settings', async () => {
    const port = fakePort('denied')
    connectLocalNetwork(port)
    await settle()
    port.change('granted')
    expect(localNetwork.get()).toBe('granted')
    expect(await ensureLocalNetwork()).toBe(true)
  })
})
