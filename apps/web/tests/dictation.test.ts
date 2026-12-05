import { createElement, useState } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Textarea, withHeard } from '../src/components/ui/textarea'
import { dictate, type Recognizer, setRecognizer, startListening, stopListening } from '../src/lib/voice'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A recognizer the test speaks through: say() sends words, stop() resolves with the last ones. */
function fakeRecognizer() {
  let heard: ((text: string) => void) | null = null
  let last = ''
  const fake = {
    started: 0,
    cancelled: 0,
    say(text: string) {
      last = text
      heard?.(text)
    },
    recognizer: {
      start(onHeard) {
        fake.started++
        heard = onHeard
        last = ''
        return { stop: async () => last, cancel: () => void fake.cancelled++ }
      },
    } satisfies Recognizer,
  }
  return fake
}

let root: Root
let host: HTMLDivElement
const value = () => host.querySelector('textarea')!.value
const mic = () => host.querySelector<HTMLButtonElement>('button[aria-label="Hold to dictate"]')
const key = (type: 'keydown' | 'keyup', k: string, init: KeyboardEventInit = {}) => mic()!.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, ...init }))

function Field({ initial = '', maxLength }: { initial?: string; maxLength?: number }) {
  const [text, setText] = useState(initial)
  return createElement(Textarea, { value: text, maxLength, onChange: (e: { target: { value: string } }) => setText(e.target.value) })
}
const render = (props: { initial?: string; maxLength?: number } = {}) => act(() => root.render(createElement(Field, props)))

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  setRecognizer(null)
})

describe('withHeard', () => {
  it('adds the words after the text, a space between, within the maximum length', () => {
    expect(withHeard('', ' hello ')).toBe('hello')
    expect(withHeard('It stops.', 'after a minute')).toBe('It stops. after a minute')
    expect(withHeard('It stops.\n', 'again')).toBe('It stops.\nagain')
    expect(withHeard('abc', '')).toBe('abc')
    expect(withHeard('abc', 'defgh', 6)).toBe('abc de')
    expect(withHeard('abc', 'def', -1)).toBe('abc def')
  })
})

describe('Textarea dictation', () => {
  it('shows no mic without a recognizer', async () => {
    setRecognizer(null)
    await render()
    expect(host.querySelector('textarea')).not.toBeNull()
    expect(mic()).toBeNull()
  })

  it('held with Enter: words appear live, release keeps them and focuses the field end; repeats are ignored', async () => {
    const fake = fakeRecognizer()
    setRecognizer(fake.recognizer)
    await render({ initial: 'It stops.' })
    await act(() => key('keydown', 'Enter'))
    await act(() => key('keydown', 'Enter', { repeat: true }))
    expect(fake.started).toBe(1)
    expect(mic()!.getAttribute('aria-pressed')).toBe('true')
    await act(() => fake.say('after a'))
    expect(value()).toBe('It stops. after a')
    await act(() => fake.say('after a minute'))
    await act(async () => key('keyup', 'Enter'))
    expect(value()).toBe('It stops. after a minute')
    expect(document.activeElement).toBe(host.querySelector('textarea'))
    expect(host.querySelector('textarea')!.selectionStart).toBe(value().length)
    expect(mic()!.getAttribute('aria-pressed')).toBe('false')
  })

  it('held with the pointer, and cut to the maximum length', async () => {
    const fake = fakeRecognizer()
    setRecognizer(fake.recognizer)
    await render({ maxLength: 5 })
    const button = mic()!
    button.setPointerCapture = vi.fn()
    await act(() => button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 })))
    await act(() => fake.say('hello world'))
    expect(value()).toBe('hello')
    await act(async () => button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })))
    expect(value()).toBe('hello')
  })

  it('Escape cancels and restores the text, before anything else sees it', async () => {
    const fake = fakeRecognizer()
    setRecognizer(fake.recognizer)
    const outside = vi.fn((event: KeyboardEvent) => event.key === 'Escape')
    document.addEventListener('keydown', outside, true)
    await render({ initial: 'Before' })
    await act(() => key('keydown', ' '))
    await act(() => fake.say('oops'))
    expect(value()).toBe('Before oops')
    await act(() => mic()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    document.removeEventListener('keydown', outside, true)
    expect(value()).toBe('Before')
    expect(fake.cancelled).toBe(1)
    expect(outside.mock.results.some((r) => r.value)).toBe(false)
  })
})

describe('one listening at a time', () => {
  it('no dictation during a voice command, and no command during a dictation', async () => {
    const fake = fakeRecognizer()
    setRecognizer(fake.recognizer)
    startListening()
    expect(dictate(() => {})).toBeNull()
    await stopListening(false)
    const handle = dictate(() => {})
    expect(handle).not.toBeNull()
    startListening()
    expect(fake.started).toBe(2)
    handle!.cancel()
    startListening()
    expect(fake.started).toBe(3)
    await stopListening(false)
  })
})
