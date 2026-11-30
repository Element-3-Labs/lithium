import type { Schemas } from '@lithium/api-client'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { Poster } from '@/components/Poster'
import { Body, Button, ErrorText, Loading, Screen } from '@/components/ui'
import { unwrap } from '@/lib/api'
import { useSession } from '@/lib/session'
import { colors, radius, space, type } from '@/theme'

function minutes(seconds: number) {
  const m = Math.round(seconds / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

export default function Item() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { api } = useSession()
  const [item, setItem] = useState<Schemas['ItemDetail'] | null>(null)
  const [children, setChildren] = useState<Schemas['Item'][]>([])
  const [error, setError] = useState('')

  // Reload when coming back from the player: progress and watched state change.
  useFocusEffect(
    useCallback(() => {
      const path = { params: { path: { id: Number(id) } } }
      Promise.all([unwrap(api.GET('/api/v1/items/{id}', path)), unwrap(api.GET('/api/v1/items/{id}/children', path))]).then(
        ([detail, kids]) => {
          setItem(detail)
          setChildren(kids)
        },
        (e) => setError((e as Error).message),
      )
    }, [api, id]),
  )

  if (!item) return error ? <Screen><ErrorText>{error}</ErrorText></Screen> : <Loading />
  const file = item.files[0]
  const resume = !item.watched && item.position > 0 && file
  const play = (start: number) => file && router.push({ pathname: '/play/[file]', params: { file: String(file.id), item: String(item.id), start: String(start), title: item.title } })

  async function toggleWatched() {
    if (!item) return
    const path = { params: { path: { id: item.id } } }
    await unwrap(item.watched ? api.DELETE('/api/v1/items/{id}/watched', path) : api.PUT('/api/v1/items/{id}/watched', path))
    setItem({ ...item, watched: !item.watched, position: 0 })
  }

  const facts = [item.year, item.runtime ? minutes(item.runtime * 60) : item.duration ? minutes(item.duration) : null, item.content_rating, item.genres.slice(0, 3).join(', ')].filter(Boolean)
  return (
    <Screen>
      {item.backdrop_url && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 480, opacity: 0.35 }}>
          <AuthImage path={`${item.backdrop_url}&width=1920`} style={{ width: '100%', height: '100%' }} />
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.xl }}>
        {item.poster_url && (
          <View style={{ width: 240, height: 360, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised }}>
            <AuthImage path={`${item.poster_url}&width=480`} style={{ width: '100%', height: '100%' }} />
          </View>
        )}
        <View style={{ flex: 1, gap: space.md, maxWidth: 900 }}>
          <Text style={{ color: colors.foreground, fontSize: type.display, fontWeight: '700' }} accessibilityRole="header">{item.title}</Text>
          <Body muted>{facts.join(' · ')}</Body>
          {item.tagline ? <Body style={{ fontStyle: 'italic' }}>{item.tagline}</Body> : null}
          {item.overview ? <Body>{item.overview}</Body> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.sm }}>
            {file && <Button label={resume ? `Resume from ${minutes(item.position)}` : 'Play'} primary autoFocus onPress={() => play(resume ? item.position : 0)} />}
            {resume && <Button label="Play from the start" onPress={() => play(0)} />}
            {(file || item.kind === 'show' || item.kind === 'season') && <Button label={item.watched ? 'Mark as unwatched' : 'Mark as watched'} onPress={toggleWatched} />}
          </View>
          <ErrorText>{error}</ErrorText>
        </View>
      </View>
      {children.length > 0 && (
        <View style={{ gap: space.md, marginTop: space.lg }}>
          <Text style={{ color: colors.foreground, fontSize: type.title, fontWeight: '600' }}>{item.kind === 'show' ? 'Seasons' : 'Episodes'}</Text>
          {item.kind === 'show' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              {children.map((season, n) => (
                <Poster key={season.id} item={season} autoFocus={!file && n === 0} onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(season.id) } })} />
              ))}
            </View>
          ) : (
            children.map((episode, n) => (
              <Focusable key={episode.id} hasTVPreferredFocus={!file && n === 0} accessibilityRole="button" accessibilityLabel={episode.title} onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(episode.id) } })} style={{ flexDirection: 'row', gap: space.md, padding: space.sm, backgroundColor: colors.surface }}>
                <Text style={{ color: colors.muted, fontSize: type.body, width: 48 }}>{episode.index_number ?? ''}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.foreground, fontSize: type.body, fontWeight: '500' }}>{episode.title}</Text>
                  {episode.overview ? <Text numberOfLines={2} style={{ color: colors.muted, fontSize: type.caption }}>{episode.overview}</Text> : null}
                </View>
                <Text style={{ color: episode.watched ? colors.success : colors.muted, fontSize: type.caption }}>{episode.watched ? 'Watched' : episode.position > 0 ? 'In progress' : ''}</Text>
              </Focusable>
            ))
          )}
        </View>
      )}
    </Screen>
  )
}
