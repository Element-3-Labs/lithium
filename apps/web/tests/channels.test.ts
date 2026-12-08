import { describe, expect, it } from 'vitest'
import { KINDS, channelChange, newChannel, overrideOf, withOverride } from '@/lib/channels'

describe('channel kinds', () => {
  it('has fields for every channel', () => {
    expect(KINDS.map((k) => k.kind)).toEqual(['device', 'telegram', 'discord', 'slack', 'email', 'ntfy', 'webhook'])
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
