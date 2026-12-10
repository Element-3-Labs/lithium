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

  it('is on by default, and turned off stays off on this device', async () => {
    let m = await load()
    expect(m.floatingUi.get()).toBe(true)
    m.setFloatingUi(false)
    expect(localStorage.getItem('lithium-floating-ui')).toBe('off')
    m = await load()
    expect(m.floatingUi.get()).toBe(false)
  })

  it('toggles html.floating with the choice', async () => {
    const m = await load()
    const stop = m.installFloatingUi()
    expect(document.documentElement.classList.contains('floating')).toBe(true)
    m.setFloatingUi(false)
    expect(document.documentElement.classList.contains('floating')).toBe(false)
    m.setFloatingUi(true)
    expect(document.documentElement.classList.contains('floating')).toBe(true)
    m.setFloatingUi(false)
    expect(document.documentElement.classList.contains('floating')).toBe(false)
    stop()
  })

  it('floats on a TV too, and follows the switch there', async () => {
    document.documentElement.classList.add('tv')
    const m = await load()
    const stop = m.installFloatingUi()
    expect(document.documentElement.classList.contains('floating')).toBe(true)
    m.setFloatingUi(false)
    expect(document.documentElement.classList.contains('floating')).toBe(false)
    stop()
  })
})
