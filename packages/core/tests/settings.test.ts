import { describe, expect, it } from 'vitest'
import { settingsSections } from '../src/settings'

const labels = (user: Parameters<typeof settingsSections>[0]) => settingsSections(user).map((s) => s.label)

describe('settings sections', () => {
  it('lists every page for an account holder, in order', () => {
    expect(labels({ kind: 'local', profile_of: null })).toEqual(['Account', 'Profiles', 'Languages', 'Playback', 'Notifications', 'Appearance', 'Devices', 'AI assistant', 'Music apps', 'Watch history', 'Agents & API', 'Servers'])
  })

  it('leaves Profiles to the holder, and a friend’s account only its own settings', () => {
    expect(labels({ kind: 'local', profile_of: 3 })).not.toContain('Profiles')
    expect(labels({ kind: 'remote' })).toEqual(['Account', 'Languages', 'Playback', 'Appearance', 'Devices', 'AI assistant', 'Servers'])
  })
})
