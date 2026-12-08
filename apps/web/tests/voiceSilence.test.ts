import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recognizer } from '../src/lib/voice'

vi.mock('../src/lib/speak', () => ({ speak: () => {} }))
const { NOTHING_MS, SILENCE_MS, setRecognizer, startListening, stopListening, voice } = await import('../src/lib/voice')

/** A recognizer the test speaks through; counts stops and cancels. */
function fake() {
  let heard: ((text: string) => void) | null = null
  let last = ''
  const counts = { stopped: 0, cancelled: 0 }
  const recognizer: Recognizer = {
    start(onHeard) {
      heard = onHeard
      last = ''
      return { stop: async () => (counts.stopped++, last), cancel: () => void counts.cancelled++ }
    },
  }
  const say = (text: string) => {
    last = text
    heard?.(text)
  }
  return Object.assign(counts, { say, recognizer })
}

describe('a tapped voice command acts once the person stops talking', () => {
  let mic: ReturnType<typeof fake>
  beforeEach(() => {
    vi.useFakeTimers()
    mic = fake()
    setRecognizer(mic.recognizer)
  })
  afterEach(async () => {
    await stopListening(false)
    vi.useRealTimers()
  })

  it('acts after a quiet moment, not while words keep coming', async () => {
    startListening(true)
    mic.say('next')
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 200)
    mic.say('next track')
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 200)
    expect(mic.stopped).toBe(0)
    expect(voice.get()?.phase).toBe('listening')
    await vi.advanceTimersByTimeAsync(300)
    expect(mic.stopped).toBe(1)
    expect(voice.get()).toMatchObject({ phase: 'done', heard: 'next track' })
  })

  it('stops without acting when nothing is said', async () => {
    startListening(true)
    await vi.advanceTimersByTimeAsync(NOTHING_MS)
    expect(mic.cancelled).toBe(1)
    expect(voice.get()).toBe(null)
  })

  it('held (a key), it waits for the release', async () => {
    startListening()
    mic.say('next')
    await vi.advanceTimersByTimeAsync(NOTHING_MS)
    expect(mic.stopped + mic.cancelled).toBe(0)
    expect(voice.get()?.phase).toBe('listening')
  })
})
