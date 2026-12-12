import { afterEach, expect, test, vi } from 'vitest'

vi.mock('@/lib/connection', () => ({ shell: () => ({ platform: 'android', tv: false }) }))
const { installTileTaps } = await import('@/lib/haptics')

afterEach(() => void (document.body.innerHTML = ''))

test('pressing a media tile taps, other clicks don’t', () => {
  const vibrate = vi.fn()
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
  const stop = installTileTaps()
  document.body.innerHTML = '<a data-media><img></a><button>Other</button>'
  document.querySelector('img')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(vibrate).toHaveBeenCalledTimes(1)
  document.querySelector('button')!.click()
  expect(vibrate).toHaveBeenCalledTimes(1)
  stop()
})
