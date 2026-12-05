import { afterEach, describe, expect, it, vi } from 'vitest'

let user: { spoken_language?: string | null; content_language?: string | null } | null = null
vi.mock('../src/lib/session', () => ({ session: { user: { get: () => user } } }))

const { contentLanguage, spokenLanguage } = await import('../src/lib/language')
const { dictate } = await import('../src/lib/voice')
const { locale } = await import('../src/lib/discover/tmdb')

afterEach(() => {
  user = null
})

describe('languages', () => {
  it('the profile’s languages, else the device’s', () => {
    expect(spokenLanguage()).toBe(navigator.language)
    expect(contentLanguage()).toBe(navigator.language)
    user = { spoken_language: 'fr-FR', content_language: null }
    expect(spokenLanguage()).toBe('fr-FR')
    expect(contentLanguage()).toBe(navigator.language)
    user = { spoken_language: 'fr-FR', content_language: 'de-DE' }
    expect(locale()).toEqual({ language: 'de-DE', region: 'DE' })
  })

  it('the browser’s recognizer listens in the spoken language', () => {
    const langs: string[] = []
    class FakeRecognition {
      lang = ''
      start() {
        langs.push(this.lang)
      }
      stop() {}
      abort() {}
    }
    ;(window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FakeRecognition
    user = { spoken_language: 'fr-CA' }
    const handle = dictate(() => {})
    handle?.cancel()
    expect(langs).toEqual(['fr-CA'])
  })
})
