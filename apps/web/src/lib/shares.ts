import type { Schemas } from '@lithium/api-client'

/** What a Test connection answer says, in a sentence. */
export function shareTestMessage(result: Schemas['ShareTest']): string {
  if (!result.ok) return `Can’t connect: ${result.reason ?? 'unknown reason'}.`
  if (result.shares.length) return `Connected. This server shares: ${result.shares.join(', ')}. Pick one to use it.`
  const entries = result.entries ?? 0
  return `Connected. ${entries} ${entries === 1 ? 'item' : 'items'} at the top of the share.`
}

/** Whether a library folder is on a network share. */
export const isShareFolder = (path: string) => /^smb:\/\//i.test(path)
