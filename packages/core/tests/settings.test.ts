import { describe, expect, it } from 'vitest'
import { settingsGroups } from '../src/settings'

const groups = (user: Parameters<typeof settingsGroups>[0]) => Object.fromEntries(settingsGroups(user).map((g) => [g.label, g.pages.map((p) => p.label)]))

describe('settings groups', () => {
  it('lists every page for an account holder, by subject', () => {
    expect(groups({ kind: 'local', profile_of: null })).toEqual({
      You: ['Account', 'Profiles', 'Languages', 'Notifications', 'Watch history'],
      App: ['Appearance', 'Playback', 'Devices'],
      Connections: ['Servers', 'AI assistant', 'Music apps', 'Agents & API'],
    })
  })

  it('leaves Profiles to the holder, and a friend’s account only its own settings', () => {
    expect(groups({ kind: 'local', profile_of: 3 }).You).toEqual(['Account', 'Languages', 'Notifications', 'Watch history'])
    expect(groups({ kind: 'remote' })).toEqual({ You: ['Account', 'Languages'], App: ['Appearance', 'Playback', 'Devices'], Connections: ['Servers', 'AI assistant'] })
  })
})
