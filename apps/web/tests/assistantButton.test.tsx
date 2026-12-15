import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/lib/servers', async () => {
  const { createStore } = await import('@/lib/store')
  return { servers: createStore([]), activeKey: () => 'a', api: () => ({ GET: () => Promise.resolve({ data: null, response: new Response('{}') }) }) }
})

const { default: AssistantButton } = await import('@/components/assistant/AssistantButton')
const { assistantInfo } = await import('@/lib/assistant')
const { queue } = await import('@/lib/queue')

describe('AssistantButton', () => {
  it('stays drawn when music starts, and rises above the bar', () => {
    assistantInfo.set({ enabled: true, available: true, models: [], chosen: null, default_model: null, effective: null, server: 'a' } as never)
    const host = document.createElement('div')
    const root = createRoot(host)
    act(() => root.render(<AssistantButton />))
    const button = () => host.querySelector('[data-assistant-button]')!
    expect(button().className).not.toContain('5.5rem')
    act(() => queue.set({ items: [], index: 0, paused: true } as never))
    expect(button().className).toContain('5.5rem')
    act(() => root.unmount())
  })
})
