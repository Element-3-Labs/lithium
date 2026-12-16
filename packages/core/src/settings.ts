export type SettingsPage = { to: string; label: string }

/** The person's settings pages by subject, in the order every app lists them; only the groups and pages they have. */
export function settingsGroups(user: { kind: string; profile_of?: number | null } | null): { label: string; pages: SettingsPage[] }[] {
  const remote = user?.kind === 'remote'
  const own = (page: SettingsPage) => (remote ? [] : [page])
  return [
    {
      label: 'You',
      pages: [
        { to: '/settings', label: 'Account' },
        // Profiles are the account holder's: friends' accounts and profiles themselves have none.
        ...(user?.profile_of != null ? [] : own({ to: '/settings/profiles', label: 'Profiles' })),
        { to: '/settings/languages', label: 'Languages' },
        ...own({ to: '/settings/notifications', label: 'Notifications' }),
        ...own({ to: '/settings/watch-history', label: 'Watch history' }),
      ],
    },
    {
      label: 'App',
      pages: [
        { to: '/settings/appearance', label: 'Appearance' },
        { to: '/settings/playback', label: 'Playback' },
        { to: '/settings/devices', label: 'Devices' },
      ],
    },
    {
      label: 'Connections',
      pages: [
        { to: '/settings/servers', label: 'Servers' },
        { to: '/settings/assistant', label: 'AI assistant' },
        ...own({ to: '/settings/music-apps', label: 'Music apps' }),
        ...own({ to: '/settings/agents', label: 'Agents & API' }),
      ],
    },
  ]
}
