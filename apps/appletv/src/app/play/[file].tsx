import type { Schemas } from '@lithium/api-client'
import { router, useLocalSearchParams, useNavigation } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Button, ErrorText, Loading } from '@/components/ui'
import { absolute } from '@lithium/core'
import { unwrap } from '@lithium/core'
import { APPLE } from '@lithium/core'
import { castControl } from '@/lib/cast'
import { saving } from '@/lib/saving'
import { useSession } from '@/lib/session'
import { Player } from '@/player/Player'
import { colors, space, type } from '@/theme'

/** How often progress is saved while playing; a cast reports its state more often, for the remote. */
const REPORT_EVERY_MS = 10_000
const CAST_REPORT_EVERY_MS = 2_000

function label(track: { language?: string | null; title?: string | null }, fallback: string) {
  return [track.language, track.title].filter(Boolean).join(' · ') || fallback
}

const optionalNumber = (value: string | undefined) => (value ? Number(value) : null)

/**
 * Plays a file, or (with `grant`) a title another device cast here: then it plays as the caster,
 * reports its state to them, and follows their remote.
 */
export default function Play() {
  const params = useLocalSearchParams<{ file: string; item: string; start: string; title: string; grant?: string; audio?: string; subtitle?: string; from?: string }>()
  const { grant } = params
  const { api, server } = useSession()
  const [session, setSession] = useState<Schemas['PlaybackSession'] | null>(null)
  const [audio, setAudio] = useState<number | null>(null)
  const [subtitle, setSubtitle] = useState<number | null>(() => optionalNumber(params.subtitle))
  const [paused, setPaused] = useState(false)
  const [volume, setVolume] = useState(1)
  const [castFrom, setCastFrom] = useState(!!grant)
  const [error, setError] = useState('')
  const position = useRef(Number(params.start) || 0)
  const lastReport = useRef(0)
  const seekRef = useRef<((seconds: number) => void) | null>(null)

  const start = useCallback(
    async (at: number, audioStream: number | null) => {
      setError('')
      try {
        const body = { capabilities: APPLE, start: at, audio_stream: audioStream }
        const next = await unwrap(
          grant
            ? api.POST('/api/v1/cast/grants/{grant}/playback', { params: { path: { grant } }, body })
            : api.POST('/api/v1/files/{id}/playback', { params: { path: { id: Number(params.file) } }, body }),
        )
        setSession(next)
        setAudio(next.audio_stream ?? null)
      } catch (e) {
        setError((e as Error).message)
      }
    },
    [api, params.file, grant],
  )

  useEffect(() => {
    void start(position.current, optionalNumber(params.audio))
  }, [start])

  const report = useCallback(
    (force = false, stopped = false) => {
      if (!session) return
      const every = grant ? CAST_REPORT_EVERY_MS : REPORT_EVERY_MS
      if (!force && Date.now() - lastReport.current < every) return
      lastReport.current = Date.now()
      if (grant) {
        const { duration, audio_tracks, subtitle_tracks } = session
        const body = { grant, position: position.current, duration: duration ?? 0, paused, stopped, volume, audio_stream: audio, subtitle_stream: subtitle, audio_tracks, subtitle_tracks }
        void api.PUT('/api/v1/cast/state', { body }).catch(() => {})
      } else if (session.duration) {
        const save = api.PUT('/api/v1/items/{id}/progress', { params: { path: { id: Number(params.item) } }, body: { position: position.current, duration: session.duration } }).catch(() => {})
        if (stopped) saving.current = save
      }
    },
    [api, params.item, session, grant, paused, volume, audio, subtitle],
  )

  // Leaving: save where we are (a cast ends) and stop the server's conversion. The save starts as the
  // screen is being removed, before the title page underneath reloads (it waits for `saving`).
  const latestReport = useRef(report)
  latestReport.current = report
  const navigation = useNavigation()
  useEffect(() => navigation.addListener('beforeRemove', () => latestReport.current(true, true)), [navigation])
  useEffect(() => {
    const id = session?.session_id
    return () => {
      if (id && server) void fetch(absolute(server, `/api/v1/playback/${id}`), { method: 'DELETE' }).catch(() => {})
    }
  }, [session, server])

  // Cast: changes reach the remote at once, and a heartbeat keeps it sure this screen is there.
  useEffect(() => {
    if (grant) report(true)
  }, [paused, volume, audio, subtitle, session])
  useEffect(() => {
    if (!grant) return
    const banner = setTimeout(() => setCastFrom(false), 5000)
    const heartbeat = setInterval(() => latestReport.current(), CAST_REPORT_EVERY_MS)
    return () => {
      clearTimeout(banner)
      clearInterval(heartbeat)
    }
  }, [grant])

  // The caster's remote.
  useEffect(() => {
    if (!grant) return
    castControl.current = (command) => {
      if (command.action === 'play' || command.action === 'pause') setPaused(command.action === 'pause')
      else if (command.action === 'volume') setVolume(command.value)
      else if (command.action === 'subtitle') setSubtitle(command.value ?? null)
      else if (command.action === 'audio') void start(position.current, command.value)
      else if (command.action === 'seek') {
        // A file seeks in place; a conversion restarts where asked.
        if (session?.method === 'direct') seekRef.current?.(command.value)
        else void start(command.value, audio)
        position.current = command.value
      } else router.back()
    }
    return () => {
      castControl.current = null
    }
  }, [grant, session, audio, start])

  const onError = useCallback((message: string) => setError(message), [])
  if (!session && !error) return <Loading />
  const offset = session?.method === 'direct' ? 0 : (session?.start ?? 0)
  // shortcut: image subtitles (burned in by the server) aren't offered here; supporting them needs a restart per choice.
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
          paused={grant ? paused : undefined}
          volume={grant ? volume : undefined}
          seekRef={seekRef}
          onTime={(t) => {
            position.current = offset + t
            report()
          }}
          onPaused={grant ? setPaused : undefined}
          onEnd={() => {
            report(true, true)
            router.back()
          }}
          onError={onError}
        />
      )}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space[4], padding: space[6], backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <Button label="Back" onPress={() => router.back()} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: type.titleSm.fontSize, fontWeight: '600' }}>
          {params.title}
          {castFrom && params.from ? <Text style={{ fontWeight: '400', color: colors.muted }}>{`  ·  Cast from ${params.from}`}</Text> : null}
        </Text>
        {(session?.audio_tracks.length ?? 0) > 1 && <Button label={`Audio: ${label(session?.audio_tracks.find((t) => t.index === audio) ?? {}, 'Default')}`} onPress={cycleAudio} />}
        {textTracks.length > 0 && <Button label={`Subtitles: ${chosen ? label(chosen, 'On') : 'Off'}`} onPress={cycleSubtitle} />}
      </View>
      {error ? (
        <View style={{ position: 'absolute', bottom: space[10], left: space[10], right: space[10] }}>
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
    </View>
  )
}
