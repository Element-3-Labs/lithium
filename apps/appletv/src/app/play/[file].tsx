import type { Schemas } from '@lithium/api-client'
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Button, ErrorText, Loading } from '@/components/ui'
import { absolute } from '@/lib/address'
import { unwrap } from '@/lib/api'
import { capabilities } from '@/lib/capabilities'
import { useSession } from '@/lib/session'
import { Player } from '@/player/Player'
import { colors, space, type } from '@/theme'

/** How often progress is saved while playing. */
const REPORT_EVERY_MS = 10_000

function label(track: { language?: string | null; title?: string | null }, fallback: string) {
  return [track.language, track.title].filter(Boolean).join(' · ') || fallback
}

export default function Play() {
  const params = useLocalSearchParams<{ file: string; item: string; start: string; title: string }>()
  const { api, server } = useSession()
  const [session, setSession] = useState<Schemas['PlaybackSession'] | null>(null)
  const [audio, setAudio] = useState<number | null>(null)
  const [subtitle, setSubtitle] = useState<number | null>(null)
  const [error, setError] = useState('')
  const position = useRef(Number(params.start) || 0)
  const lastReport = useRef(0)

  const start = useCallback(
    async (at: number, audioStream: number | null) => {
      setError('')
      try {
        const next = await unwrap(
          api.POST('/api/v1/files/{id}/playback', { params: { path: { id: Number(params.file) } }, body: { capabilities: capabilities(), start: at, audio_stream: audioStream } }),
        )
        setSession(next)
        setAudio(next.audio_stream ?? null)
      } catch (e) {
        setError((e as Error).message)
      }
    },
    [api, params.file],
  )

  useEffect(() => {
    void start(position.current, null)
  }, [start])

  const report = useCallback(
    (force = false) => {
      if (!session?.duration || (!force && Date.now() - lastReport.current < REPORT_EVERY_MS)) return
      lastReport.current = Date.now()
      void api.PUT('/api/v1/items/{id}/progress', { params: { path: { id: Number(params.item) } }, body: { position: position.current, duration: session.duration } }).catch(() => {})
    },
    [api, params.item, session],
  )

  // Leaving: save where we are and stop the server's conversion.
  useEffect(() => {
    const id = session?.session_id
    return () => {
      report(true)
      if (id && server) void fetch(absolute(server, `/api/v1/playback/${id}`), { method: 'DELETE' }).catch(() => {})
    }
  }, [session, server, report])

  const onError = useCallback((message: string) => setError(message), [])
  if (!session && !error) return <Loading />
  const offset = session?.method === 'direct' ? 0 : (session?.start ?? 0)
  const textTracks = session?.subtitle_tracks.filter((t) => t.url) ?? []
  const chosen = textTracks.find((t) => t.index === subtitle)
  const cycleSubtitle = () => {
    const order = [null, ...textTracks.map((t) => t.index)]
    setSubtitle(order[(order.indexOf(subtitle) + 1) % order.length] ?? null)
  }
  const cycleAudio = () => {
    const tracks = session?.audio_tracks ?? []
    const next = tracks[(tracks.findIndex((t) => t.index === audio) + 1) % tracks.length]
    if (next) void start(position.current, next.index)
  }

  return (
    <View style={{ flex: 1, backgroundColor: 'black' }}>
      {session && server && (
        <Player
          key={session.session_id}
          url={absolute(server, session.url)}
          hls={session.method !== 'direct'}
          seekTo={session.method === 'direct' ? session.start : 0}
          subtitle={chosen?.url ? { url: absolute(server, chosen.url), language: chosen.language ?? null } : null}
          onTime={(t) => {
            position.current = offset + t
            report()
          }}
          onEnd={() => {
            report(true)
            router.back()
          }}
          onError={onError}
        />
      )}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <Button label="Back" onPress={() => router.back()} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: type.title, fontWeight: '600' }}>{params.title}</Text>
        {(session?.audio_tracks.length ?? 0) > 1 && <Button label={`Audio: ${label(session?.audio_tracks.find((t) => t.index === audio) ?? {}, 'Default')}`} onPress={cycleAudio} />}
        {textTracks.length > 0 && <Button label={`Subtitles: ${chosen ? label(chosen, 'On') : 'Off'}`} onPress={cycleSubtitle} />}
      </View>
      {error ? (
        <View style={{ position: 'absolute', bottom: space.xl, left: space.xl, right: space.xl }}>
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
    </View>
  )
}
