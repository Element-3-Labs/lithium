import { afterEach, describe, expect, it, vi } from 'vitest'

const capacitor = (platform: string) => ({ getPlatform: () => platform, isNativePlatform: () => true })

/** connection.ts reads the shell once, when it loads: load it fresh for each case. */
async function load(setup: () => void) {
  vi.resetModules()
  setup()
  return import('./connection')
}

afterEach(() => {
  delete window.lithiumShell
  delete window.Capacitor
  vi.unstubAllGlobals()
})

describe('shell, device name and kind', () => {
  it('a browser', async () => {
    const c = await load(() => {})
    expect([c.shell(), c.deviceName(), c.appKind(), c.mode]).toEqual([null, 'Web browser', 'browser', 'served'])
  })

  it('the Android app on a TV', async () => {
    const c = await load(() => (window.lithiumShell = { platform: 'android', tv: true, form: 'tv' }))
    expect([c.deviceName(), c.appKind(), c.mode]).toEqual(['Android TV', 'tv', 'app'])
  })

  it('the Android app on a phone and a tablet', async () => {
    let c = await load(() => (window.lithiumShell = { platform: 'android', tv: false, form: 'phone' }))
    expect([c.shell()?.tv, c.deviceName(), c.appKind()]).toEqual([false, 'Android phone', 'phone'])
    c = await load(() => (window.lithiumShell = { platform: 'android', tv: false, form: 'tablet' }))
    expect(c.deviceName()).toBe('Android tablet')
  })

  it('an older Android app, without lithiumShell, is a TV', async () => {
    const c = await load(() => (window.Capacitor = capacitor('android')))
    expect([c.shell()?.tv, c.deviceName()]).toEqual([true, 'Android TV'])
  })

  it('the iOS app on an iPhone and an iPad', async () => {
    let c = await load(() => {
      window.Capacitor = capacitor('ios')
      vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', maxTouchPoints: 5 })
    })
    expect([c.shell(), c.deviceName(), c.appKind(), c.mode]).toEqual([{ platform: 'ios', tv: false, form: 'phone' }, 'iPhone', 'phone', 'app'])
    c = await load(() => {
      window.Capacitor = capacitor('ios')
      vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })
    })
    expect(c.deviceName()).toBe('iPad')
  })

  it('the desktop app', async () => {
    const c = await load(() => (window.__TAURI_INTERNALS__ = {}))
    expect([c.deviceName(), c.appKind()]).toEqual(['Desktop app', 'desktop'])
    delete window.__TAURI_INTERNALS__
  })
})
