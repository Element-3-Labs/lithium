import { describe, expect, it } from 'vitest'
import { bestLocale, LOCALES, localeName, reply, saidAloud } from '../src'

describe('bestLocale', () => {
  it('takes the same tag, else the same language, else en-US', () => {
    expect(bestLocale('fr-FR')).toBe('fr-FR')
    expect(bestLocale('fr-ca')).toBe('fr-CA')
    expect(bestLocale('fr-BE')).toBe('fr-FR')
    expect(bestLocale('de')).toBe('de-DE')
    expect(bestLocale('tlh')).toBe('en-US')
    expect(bestLocale(undefined)).toBe('en-US')
  })
  it('lists only well-formed tags', () => {
    for (const tag of LOCALES) expect(tag).toMatch(/^[a-z]{2}-[A-Z]{2}$/)
  })
})

describe('localeName', () => {
  it('names a language in itself, capitalized', () => {
    expect(localeName('fr-FR')).toMatch(/^Français/)
    expect(localeName('de-DE')).toMatch(/^Deutsch/)
    expect(localeName('en-US')).toBe('English (United States)')
    expect(localeName('pt-BR')).toBe('Português (Brasil)')
  })
})

describe('reply', () => {
  it('speaks French to French speakers, English to the others', () => {
    expect(reply('fr-CA', { key: 'paused' })).toEqual({ text: 'En pause', lang: 'fr-CA' })
    expect(reply('en-GB', { key: 'paused' })).toEqual({ text: 'Paused', lang: 'en-GB' })
    expect(reply('de-DE', { key: 'paused' })).toEqual({ text: 'Paused', lang: 'en-US' })
    expect(reply(null, { key: 'next' })).toEqual({ text: 'Next song', lang: 'en-US' })
  })
  it('names the subject when there is one', () => {
    expect(reply('fr-FR', { key: 'play', subject: 'Daft Punk' }).text).toBe('Lecture de Daft Punk')
    expect(reply('en-US', { key: 'play' }).text).toBe('Playing')
    expect(reply('fr-FR', { key: 'title', subject: 'Heat' }).text).toBe('Heat')
  })
})

describe('saidAloud', () => {
  it('says only what couldn’t be done, not what was', () => {
    expect(saidAloud({ key: 'playing' })).toBe(false)
    expect(saidAloud({ key: 'play', subject: 'Muse' })).toBe(false)
    expect(saidAloud({ key: 'nothing-playing' })).toBe(true)
    expect(saidAloud({ key: 'failed' })).toBe(true)
  })
})
