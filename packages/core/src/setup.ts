export type SetupStepId = 'owner' | 'library' | 'tmdb' | 'household' | 'servers' | 'devices' | 'outside' | 'downloads' | 'plex' | 'equalizer'
export type SetupStep = { id: SetupStepId; label: string; done: boolean }

/** What the checklist is ticked from: this server's settings and this install's household. */
export type SetupState = {
  libraries: number
  tmdbKeySet: boolean
  /** This install has a household. */
  household: boolean
  /** Servers in the household. */
  householdServers: number
  /** The owner's signed-in devices. */
  devices: number
  /** Remote access is on, or a public name is set. */
  outside: boolean
  downloads: boolean
  plex: boolean
  /** The equalizer is on and follows each song's genre. */
  equalizer: boolean
}

/** Setup steps in order; the first not done is "next". */
export function setupSteps(state: SetupState): SetupStep[] {
  return [
    { id: 'owner', label: 'Create your account', done: true },
    { id: 'library', label: 'Add a library', done: state.libraries > 0 },
    { id: 'tmdb', label: 'Add a TMDB key for posters', done: state.tmdbKeySet },
    { id: 'household', label: 'Set up your household', done: state.household },
    { id: 'servers', label: 'Add your other servers', done: state.householdServers > 1 },
    { id: 'devices', label: 'Put Lithium on your other devices', done: state.devices > 1 },
    { id: 'outside', label: 'Watch away from home', done: state.outside },
    { id: 'downloads', label: 'Allow downloads for offline', done: state.downloads },
    { id: 'plex', label: 'Bring your Plex history', done: state.plex },
    { id: 'equalizer', label: 'Try the equalizer by genre', done: state.equalizer },
  ]
}

export function nextStep(steps: SetupStep[]): SetupStep | undefined {
  return steps.find((step) => !step.done)
}
