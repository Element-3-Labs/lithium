export type SetupStep = { id: 'owner' | 'library' | 'tmdb' | 'household'; label: string; done: boolean }

/** Setup steps in order; the first not done is "next". */
export function setupSteps(state: { libraries: number; tmdbKeySet: boolean; accounts: number; invites?: number }): SetupStep[] {
  return [
    { id: 'owner', label: 'Create your account', done: true },
    { id: 'library', label: 'Add a library', done: state.libraries > 0 },
    { id: 'tmdb', label: 'Add a TMDB key for movie posters', done: state.tmdbKeySet },
    { id: 'household', label: 'Invite your household', done: state.accounts > 1 || (state.invites ?? 0) > 0 },
  ]
}

export function nextStep(steps: SetupStep[]): SetupStep | undefined {
  return steps.find((step) => !step.done)
}
