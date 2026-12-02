import { afterEach, describe, expect, it, vi } from 'vitest'

// The module reads localStorage when it loads: each case loads a fresh copy.
async function load() {
  vi.resetModules()
  return import('../src/lib/floatingUi')
}

describe('Floating UI', () => {
  afterEach(() => {
    localStorage.clear()
    document.documentElement.className = ''
  })

  it('is off by default and kept on this device', async () => {
    let m = await load()
    expect(m.floatingUi.get()).toBe(false)
    m.setFloatingUi(true)
    expect(localStorage.getItem('lithium-floating-ui')).toBe('on')
    m = await load()
    expect(m.floatingUi.get()).toBe(true)
  })

  it('toggles html.floating with the choice', async () => {
    const m = await load()
    const stop = m.installFloatingUi()
    expect(document.documentElement.classList.contains('floating')).toBe(false)
    m.setFloatingUi(true)
    expect(document.documentElement.classList.contains('floating')).toBe(true)
    m.setFloatingUi(false)
    expect(document.documentElement.classList.contains('floating')).toBe(false)
    stop()
  })

  it('never floats on a TV', async () => {
    document.documentElement.classList.add('tv')
    localStorage.setItem('lithium-floating-ui', 'on')
    const m = await load()
    const stop = m.installFloatingUi()
    expect(document.documentElement.classList.contains('floating')).toBe(false)
    stop()
  })
})
