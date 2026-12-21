import { absolute, unwrap } from '@lithium/core'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Text, useTVEventHandler, View } from 'react-native'
import { Button } from '@/components/ui'
import { useMenuKey } from '@/lib/menuKey'
import { ServerScope, useSession } from '@/lib/session'
import { Player } from '@/player/Player'
import { colors, px, space, type } from '@/theme'

/**
 * A title's trailer, full screen (web components/TrailerPlayer.tsx): tvOS has no YouTube player, so
 * the server prepares it as an MP4 (a trailer file next to the media, or TMDB's YouTube one it
 * fetches). Play/Pause or a click pauses, Menu closes it.
 */
export default function TrailerScreen() {
  const { item, server, title } = useLocalSearchParams<{ item: string; server: string; title?: string }>()
  return (
    <ServerScope server={server}>
      <Trailer item={Number(item)} title={title ?? 'Trailer'} />
    </ServerScope>
  )
}

function Trailer({ item, title }: { item: number; title: string }) {
  const { api, server } = useSession()
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  const [loading, setLoading] = useState(true)
  const seekRef = useRef<(seconds: number) => void>(() => {})

  useEffect(() => {
    let live = true
    unwrap(api.POST('/api/v1/items/{id}/trailer', { params: { path: { id: item } } })).then(
      (r) => live && server && setUrl(absolute(server, r.url)),
      (e: Error) => live && setError(e.message || 'This trailer can’t play here.'),
    )
    return () => {
      live = false
    }
  }, [api, server, item])

  useTVEventHandler((event) => {
    if ((event.eventType === 'playPause' || event.eventType === 'select') && event.eventKeyAction !== 0) setPaused((p) => !p)
  })
  useMenuKey(() => (router.back(), true))

  return (
    <View style={{ flex: 1, backgroundColor: 'black' }}>
      {url && !error && (
        <Player
          url={url}
          hls={false}
          seekTo={0}
          paused={paused}
          title={title}
          onPlayingChange={(playing) => setPaused(!playing)}
          seekRef={seekRef}
          onTime={() => {}}
          onLoading={setLoading}
          onEnd={() => router.back()}
          onError={setError}
        />
      )}
      {error ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[4] }}>
          <Text style={[type.body, { color: colors.foreground }]}>This trailer can’t play here.</Text>
          <Button large autoFocus label="Close" onPress={() => router.back()} />
        </View>
      ) : (
        (loading || paused) && (
          <View pointerEvents="none" style={{ position: 'absolute', left: space[10], right: space[10], bottom: space[10], flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            {loading && <ActivityIndicator color={colors.foreground} />}
            <Text numberOfLines={1} style={[type.titleSm, { fontSize: px(24), color: colors.foreground }]}>
              {`${title} · ${loading ? (url ? 'Trailer' : 'Getting the trailer…') : 'Paused'}`}
            </Text>
          </View>
        )
      )}
    </View>
  )
}
