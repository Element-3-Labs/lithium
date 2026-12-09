import { describe, expect, it } from 'vitest'
import { KINDS, SERVER_KINDS, channelChange, newChannel, overrideOf, phoneNumber, withOverride } from '@/lib/channels'

describe('channel kinds', () => {
  it('has fields for every channel', () => {
    expect(KINDS.map((k) => k.kind)).toEqual(['device', 'telegram', 'discord', 'slack', 'email', 'ntfy', 'whatsapp', 'webhook'])
  })

  it('posts a server channel’s WhatsApp in a group, a person’s to their number', () => {
    expect(SERVER_KINDS.map((k) => k.kind)).not.toContain('device')
    expect(SERVER_KINDS.find((k) => k.kind === 'whatsapp')?.fields.map((f) => f.name)).toEqual(['group'])
    expect(KINDS.find((k) => k.kind === 'whatsapp')?.fields.map((f) => f.name)).toEqual(['phone'])
  })
})

describe('channel overrides', () => {
  it('reads three states', () => {
    const overrides = { 'library.new': true, 'request.available': false }
    expect(overrideOf(overrides, 'library.new')).toBe('on')
    expect(overrideOf(overrides, 'request.available')).toBe('off')
    expect(overrideOf(overrides, 'episode.new')).toBe('same')
  })

  it('sets and clears without touching the others', () => {
    const overrides = { 'library.new': true }
    expect(withOverride(overrides, 'episode.new', 'off')).toEqual({ 'library.new': true, 'episode.new': false })
    expect(withOverride(overrides, 'library.new', 'same')).toEqual({})
    expect(overrides).toEqual({ 'library.new': true })
  })
})

describe('channel bodies', () => {
  it('sends only filled fields', () => {
    expect(newChannel('telegram', { name: ' ', secret: ' 1:abc ', chat_id: '42', topic: '' })).toEqual({
      kind: 'telegram',
      name: null,
      config: { chat_id: '42' },
      secret: '1:abc',
    })
  })

  it('keeps the saved secret when left blank', () => {
    expect(channelChange('ntfy', { name: 'Phone', secret: '  ', topic: 'lithium' })).toEqual({ name: 'Phone', config: { topic: 'lithium' } })
    expect(channelChange('telegram', { secret: 'new' })).toMatchObject({ secret: 'new' })
    expect(channelChange('slack', { secret: 'hooks.slack.com/services/x' })).toMatchObject({ secret: 'https://hooks.slack.com/services/x' })
    expect(newChannel('ntfy', { topic: 't', server: 'ntfy.example.com' }).config).toEqual({ topic: 't', server: 'https://ntfy.example.com' })
  })
})

describe('phoneNumber', () => {
  it('takes international numbers, with spaces, dashes, dots or brackets', () => {
    expect(phoneNumber('+41 79 123 45 67')).toBe('+41791234567')
    expect(phoneNumber(' 0041 (79) 123-45.67 ')).toBe('+41791234567')
    expect(phoneNumber('+15550100')).toBe('+15550100')
  })

  it('refuses national, short, long or lettered numbers', () => {
    for (const bad of ['079 123 45 67', '+41 79', '+41 79 123 45 67 89 01 23', '+41 abc 123 45', '+0 79 123 45 67', '', '+']) {
      expect(phoneNumber(bad), bad).toBeNull()
    }
  })
})

describe('newChannel', () => {
  it('keeps a WhatsApp number or group in its config', () => {
    expect(newChannel('whatsapp', { phone: ' +41 79 123 45 67 ' }).config).toEqual({ phone: '+41791234567' })
    expect(newChannel('whatsapp', { group: '1203@g.us', name: 'Family' })).toEqual({ kind: 'whatsapp', name: 'Family', config: { group: '1203@g.us' } })
  })
})
