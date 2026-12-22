import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { CrossfadeButton } = await import('@/components/settings/DeviceControls')
const { setCrossfade } = await import('@/lib/crossfade')

/** The queue's Crossfade, opened: its label and the sections it offers. */
function open(video = false) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => root.render(<CrossfadeButton video={video} />))
  const button = host.querySelector('button')!
  act(() => button.click())
  const sections = [...document.querySelectorAll('h3')].map((h) => h.textContent)
  const label = button.getAttribute('aria-label')
  act(() => root.unmount())
  host.remove()
  return { label, sections }
}

afterEach(() => {
  delete (window as { lithiumShell?: unknown }).lithiumShell
  setCrossfade({ seconds: 0, videos: 0 })
})

describe('Crossfade in the queue', () => {
  it('offers songs and videos, and shows the length of what plays', () => {
    setCrossfade({ seconds: 6, videos: 3 })
    expect(open()).toEqual({ label: 'Crossfade · 6 s', sections: ['Between songs', 'Between videos'] })
    expect(open(true).label).toBe('Crossfade · 3 s')
  })

  it('leaves out the videos in a TV shell, where one video plays at a time', () => {
    ;(window as { lithiumShell?: unknown }).lithiumShell = { platform: 'tizen', tv: true }
    expect(open(true)).toEqual({ label: 'Crossfade · Off', sections: ['Between songs'] })
  })
})
