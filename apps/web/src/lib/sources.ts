import type { Schemas } from '@lithium/api-client'
import { mergeTitles, type Source } from './titles'

type Item = Schemas['Item']

/** One "Continue watching" entry per title across servers: the most recently played copy, most recent first. */
export function continueRows<T extends Item>(sources: Source<T>[]): Source<T>[] {
  const played = (s: Source<T>) => s.item.last_played_at ?? ''
  return mergeTitles(sources)
    .map((group) => group.reduce((best, s) => (played(s) > played(best) ? s : best)))
    .sort((a, b) => played(b).localeCompare(played(a)))
}

export { versionLabel } from '@lithium/core'
