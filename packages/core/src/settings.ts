/** The person's settings pages, in the order every app lists them. */
export function settingsSections(user: { kind: string; profile_of?: number | null } | null): { to: string; label: string }[] {
  const remote = user?.kind === 'remote'
  return [
    { to: '/settings', label: 'Account' },
    // Profiles are the account holder's: friends' accounts and profiles themselves have none.
    ...(remote || user?.profile_of != null ? [] : [{ to: '/settings/profiles', label: 'Profiles' }]),
    { to: '/settings/languages', label: 'Languages' },
    { to: '/settings/playback', label: 'Playback' },
    ...(remote ? [] : [{ to: '/settings/notifications', label: 'Notifications' }]),
    { to: '/settings/appearance', label: 'Appearance' },
    { to: '/settings/devices', label: 'Devices' },
    { to: '/settings/assistant', label: 'AI assistant' },
    ...(remote ? [] : [{ to: '/settings/music-apps', label: 'Music apps' }]),
    ...(remote ? [] : [{ to: '/settings/watch-history', label: 'Watch history' }]),
    ...(remote ? [] : [{ to: '/settings/agents', label: 'Agents & API' }]),
    { to: '/settings/servers', label: 'Servers' },
  ]
}
