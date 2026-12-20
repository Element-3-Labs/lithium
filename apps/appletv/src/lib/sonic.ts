import type { ApiClient } from '@lithium/api-client'
import { pathStart, toEntries, unwrap } from '@lithium/core'
import { AudioWaveform, Route } from 'lucide-react-native'
import type { MenuAction } from '@/components/ItemMenu'
import { continueWith, clearUpcoming, failed, notice, queue, startRadio } from './queue'

/** Plays the songs that lead, by sound, from the song playing to song `to`, after it (web lib/sonic.ts). */
export async function playPath(api: ApiClient, server: string, to: number) {
  const start = pathStart(queue.get(), server, to)
  if ('problem' in start) return notice.set({ text: start.problem, tone: 'error' })
  try {
    const songs = await unwrap(api.POST('/api/v1/sonic/path', { body: { from: start.from, to } }))
    clearUpcoming()
    continueWith(toEntries(server, songs.slice(1)))
    notice.set({ text: `${songs.length - 1} songs on the way`, tone: 'success' })
  } catch (e) {
    failed(e)
  }
}

/** A song, album or artist's actions by sound: a radio that sounds like it, and (a song) a path to it. */
export const soundActions = (api: ApiClient, server: string, item: { id: number; kind: string; title: string }): MenuAction[] => [
  { label: 'Radio by sound', icon: AudioWaveform, onSelect: () => startRadio(api, server, { sound: item.id }, `Sounds like ${item.title}`) },
  ...(item.kind === 'track' ? [{ label: 'Path here from the song playing', icon: Route, onSelect: () => void playPath(api, server, item.id) }] : []),
]
