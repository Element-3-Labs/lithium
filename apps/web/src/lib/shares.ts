import type { Schemas } from '@lithium/api-client'
import { timeAgo } from '@lithium/core'

/** What a Test connection answer says, in a sentence. */
export function shareTestMessage(result: Schemas['ShareTest']): string {
  if (!result.ok) return `Can’t connect: ${result.reason ?? 'unknown reason'}.`
  if (result.shares.length) return `Connected. This server shares: ${result.shares.join(', ')}. Pick one to use it.`
  const entries = result.entries ?? 0
  return `Connected. ${entries} ${entries === 1 ? 'item' : 'items'} at the top of the share.`
}

/** Whether a library folder is on a network share. */
export const isShareFolder = (path: string) => /^smb:\/\//i.test(path)

/** A share's status line: a tone for its dot, and the words that say it (never colour alone). */
export function shareStatusText(status: Schemas['ShareStatus'], now = Date.now()): { tone: 'success' | 'danger' | 'muted'; text: string } {
  const at = status.checked_at == null ? null : status.checked_at * 1000
  if (status.state === 'checking') return { tone: 'muted', text: 'Checking…' }
  if (status.state === 'online') return { tone: 'success', text: at == null ? 'Connected' : `Connected · checked ${timeAgo(new Date(at).toISOString(), now)}` }
  if (status.state === 'offline') return { tone: 'danger', text: `Can’t connect: ${status.error ?? 'unknown reason'}${at == null ? '' : ` · since ${since(at, now)}`}` }
  return { tone: 'muted', text: 'Not checked yet' }
}

function since(at: number, now: number): string {
  const time = new Date(at)
  const clock = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return new Date(now).toDateString() === time.toDateString() ? clock : `${time.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${clock}`
}
