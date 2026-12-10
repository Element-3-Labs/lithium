import { describe, expect, it } from 'vitest'
import { detailsChange, KINDS, numberOrNull, ROLE_OPTIONS, toggleKind } from './playlistForm'

describe('toggleKind', () => {
  it('unchecks one of everything, and checking the last back means anything', () => {
    const fewer = toggleKind(KINDS, 'music')
    expect(fewer).toEqual(KINDS.filter((k) => k !== 'music'))
    expect(toggleKind(fewer!, 'music')).toBeNull()
  })
  it('means anything when nothing is left', () => expect(toggleKind(['movie'], 'movie')).toBeNull())
})

describe('numberOrNull', () => {
  it('reads a number, and empty or junk as no limit', () => {
    expect(numberOrNull(' 1990 ')).toBe(1990)
    expect(numberOrNull('')).toBeNull()
    expect(numberOrNull('abc')).toBeNull()
  })
})

describe('detailsChange', () => {
  it('sends the kinds only for the owner of a list', () => {
    expect(detailsChange({ role: 'owner', kind: 'manual' }, 'A', 'B', ['movie'])).toEqual({ name: 'A', description: 'B', allowed_kinds: ['movie'] })
    expect(detailsChange({ role: 'owner', kind: 'manual' }, 'A', '', null)).toEqual({ name: 'A', description: '', any_kind: true })
    expect(detailsChange({ role: 'manage', kind: 'manual' }, 'A', '', ['movie'])).toEqual({ name: 'A', description: '' })
    expect(detailsChange({ role: 'owner', kind: 'smart' }, 'A', '', null)).toEqual({ name: 'A', description: '' })
  })
})

it('offers every role but owner', () => expect(ROLE_OPTIONS.map((r) => r.value)).toEqual(['view', 'add', 'edit', 'manage']))
