import { describe, expect, it } from 'vitest'
import { filterCatalog, initialValues, plainText, settingsBody, validSource, type CatalogEntry, type Setting } from '../src/lib/indexerSites'

const entry = (name: string, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({
  id: name.toLowerCase(),
  name,
  description: '',
  language: 'en-US',
  type: 'public',
  added: false,
  unsupported: null,
  ...extra,
})

const fields: Setting[] = [
  { name: 'username', type: 'text', label: 'Username' },
  { name: 'password', type: 'password', label: 'Password' },
  { name: 'freeleech', type: 'checkbox', label: 'Freeleech only', default: 'true' },
  { name: 'sort', type: 'select', label: 'Sort', default: 'added', options: [{ value: 'added', label: 'Added' }] },
  { name: 'info_about', type: 'info', label: 'About', default: 'Read <b>this</b>' },
]

describe('indexer sites', () => {
  it('shows notes as plain text', () => {
    expect(plainText('Use <b>top100</b> lists.<br>Then &amp; more')).toBe('Use top100 lists.\nThen & more')
  })

  it('filters the catalog by words, sites that can be added first', () => {
    const list = [entry('Alpha', { unsupported: 'a captcha at sign-in' }), entry('Alpha Two', { description: 'films' }), entry('Beta', { language: 'fr-FR' })]
    expect(filterCatalog(list, 'alpha').map((e) => e.name)).toEqual(['Alpha Two', 'Alpha'])
    expect(filterCatalog(list, 'fr').map((e) => e.name)).toEqual(['Beta'])
    expect(filterCatalog(list, 'alpha films').map((e) => e.name)).toEqual(['Alpha Two'])
    expect(filterCatalog(list, '')).toHaveLength(3)
  })

  it('starts from defaults or saved values, never showing secrets', () => {
    expect(initialValues(fields)).toEqual({ username: '', password: '', freeleech: true, sort: 'added' })
    expect(initialValues(fields, { username: 'alex', freeleech: false, sitelink: 'https://b.example/' })).toEqual({
      username: 'alex',
      password: '',
      freeleech: false,
      sort: 'added',
      sitelink: 'https://b.example/',
    })
  })

  it('sends every value but empty secrets', () => {
    expect(settingsBody(fields, { username: 'alex', password: '', freeleech: false, sort: 'added' })).toEqual({ username: 'alex', freeleech: false, sort: 'added' })
    expect(settingsBody(fields, { username: 'alex', password: 'pw', freeleech: true, sort: 'added' }).password).toBe('pw')
  })

  it('accepts links and server folders as sources', () => {
    expect(validSource('https://github.com/someone/defs/tree/main/sites')).toBe(true)
    expect(validSource('/srv/definitions')).toBe(true)
    expect(validSource('ftp://x')).toBe(false)
    expect(validSource('definitions')).toBe(false)
  })
})
