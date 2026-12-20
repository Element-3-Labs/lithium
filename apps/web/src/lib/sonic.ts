import { pathStart, toEntries, unwrap } from '@lithium/core'
import type { MenuAction } from '@/components/ItemMenu'
import { AudioWaveform, Route } from 'lucide-react'
import { toast } from 'sonner'
import { continueWith, clearUpcoming, queue, startRadio } from './queue'
import { api } from './servers'

/** Plays the songs that lead, by sound, from the song playing to song `to`, after it. */
export async function playPath(server: string, to: number) {
  const start = pathStart(queue.get(), server, to)
  if ('problem' in start) return void toast.error(start.problem)
  try {
    const songs = await unwrap(api(server).POST('/api/v1/sonic/path', { body: { from: start.from, to } }))
    clearUpcoming()
    continueWith(toEntries(server, songs.slice(1)))
    toast.success(`${songs.length - 1} songs on the way`)
  } catch (e) {
    toast.error((e as Error).message)
  }
}

/** A song, album or artist's actions by sound: a radio that sounds like it, and (a song) a path to it. */
export const soundActions = (server: string, item: { id: number; kind: string; title: string }): MenuAction[] => [
  { label: 'Radio by sound', icon: AudioWaveform, onSelect: () => startRadio(server, { sound: item.id }, `Sounds like ${item.title}`) },
  ...(item.kind === 'track' ? [{ label: 'Path here from the song playing', icon: Route, onSelect: () => void playPath(server, item.id) }] : []),
]
