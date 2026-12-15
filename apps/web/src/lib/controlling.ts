import { createStore } from './store'

/** The app this one controls: its player bar and queue show and drive that app's. Apart from remote.ts, so players can read it without its imports. */
export const controlling = createStore<{ id: number; device: string } | null>(null)
