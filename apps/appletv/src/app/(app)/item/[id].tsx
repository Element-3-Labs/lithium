import type { Schemas } from '@lithium/api-client'
import { formatDuration, formatRuntime, unwrap } from '@lithium/core'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Check, Play, RotateCcw } from 'lucide-react-native'
import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { Page } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Row } from '@/components/Row'
import { Skeleton } from '@/components/Skeleton'
import { Button, ErrorText } from '@/components/ui'
import { artOf, useFocusArtwork, useTheme } from '@/lib/artwork'
import { saving } from '@/lib/saving'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

/** The hero cover's width: the web's minmax(12rem, 18rem) column at its widest. */
const COVER = px(288)

/**
 * A title page (web pages/title/[ref].tsx, header from components/title/TitleHeader.tsx): the cover beside
 * the title, facts, actions and overview; its colours and backdrop; then its seasons or episodes.
 */
export default function Item() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { api } = useSession()
  const theme = useTheme()
  const [item, setItem] = useState<Schemas['ItemDetail'] | null>(null)
  const [children, setChildren] = useState<Schemas['Item'][]>([])
  const [error, setError] = useState('')
  const { feature } = useFocusArtwork(item && artOf(item))

  // Reload when coming back from the player: progress and watched state change.
  useFocusEffect(
    useCallback(() => {
      const path = { params: { path: { id: Number(id) } } }
      saving.current
        .then(() => Promise.all([unwrap(api.GET('/api/v1/items/{id}', path)), unwrap(api.GET('/api/v1/items/{id}/children', path))]))
        .then(
          ([detail, kids]) => {
            setItem(detail)
            setChildren(kids)
          },
          (e) => setError((e as Error).message),
        )
    }, [api, id]),
  )

  if (!item)
    return (
      <Page>
        <ErrorText>{error}</ErrorText>
        {!error && (
          <View style={{ flexDirection: 'row', gap: space[10] }}>
            <Skeleton style={{ width: COVER, aspectRatio: 2 / 3, borderRadius: radius.xl }} />
            <View style={{ flex: 1, justifyContent: 'flex-end', gap: space[5] }}>
              <Skeleton style={{ width: '60%', height: px(48) }} />
              <Skeleton style={{ width: '40%', height: px(24) }} />
            </View>
          </View>
        )}
      </Page>
    )
  const file = item.files[0]
  const resume = !item.watched && item.position > 0 && file
  const play = (start: number) => file && router.push({ pathname: '/play/[file]', params: { file: String(file.id), item: String(item.id), start: String(start), title: item.title } })

  async function toggleWatched() {
    if (!item) return
    const path = { params: { path: { id: item.id } } }
    await unwrap(item.watched ? api.DELETE('/api/v1/items/{id}/watched', path) : api.PUT('/api/v1/items/{id}/watched', path))
    setItem({ ...item, watched: !item.watched, position: 0 })
  }

  const wide = ['episode', 'video'].includes(item.kind)
  const square = ['album', 'track', 'artist'].includes(item.kind)
  const facts = [item.year, formatRuntime(item.runtime ?? (item.duration ? Math.round(item.duration / 60) : null)), item.studios[0], ...item.genres.slice(0, 3)].filter(Boolean)
  const icon = (Icon: typeof Play, color: string, fill?: boolean) => <Icon size={px(16)} color={color} fill={fill ? color : 'none'} />
  return (
    <Page>
      <View style={{ gap: space[14] }}>
        <View style={{ flexDirection: 'row', gap: space[10], alignItems: 'flex-end' }}>
          <View style={{ width: wide ? COVER * 1.5 : COVER, aspectRatio: wide ? 16 / 9 : square ? 1 : 2 / 3, borderRadius: radius.xl, boxShadow: `0 ${px(24)}px ${px(48)}px ${px(-16)}px rgba(0,0,0,0.7)` }}>
            <View style={{ flex: 1, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: theme.surfaceRaised }}>
              {item.poster_url && <AuthImage path={item.poster_url} width={COVER} style={{ width: '100%', height: '100%' }} accessibilityLabel={item.title} />}
            </View>
          </View>
          <View style={{ flex: 1, gap: space[5] }}>
            <Text accessibilityRole="header" style={[type.display, { color: colors.foreground }]}>
              {item.title}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[2] }}>
              {item.content_rating ? (
                <Text style={[type.bodySm, { color: colors.muted, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.sm, paddingHorizontal: space[1.5], lineHeight: px(24) }]}>{item.content_rating}</Text>
              ) : null}
              {facts.length > 0 && <Text style={[type.body, { color: colors.muted }]}>{facts.join(' · ')}</Text>}
            </View>
            {item.tagline ? <Text style={[type.bodyLg, { color: colors.foreground, fontStyle: 'italic' }]}>{item.tagline}</Text> : null}
            {item.overview ? <Text style={[type.bodyLg, { color: colors.foreground, maxWidth: px(18 * 0.55 * 68) }]}>{item.overview}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3], paddingTop: space[2] }}>
              {file && <Button large primary autoFocus icon={icon(Play, theme.accentForeground, true)} label={resume ? `Resume from ${formatDuration(item.position)}` : 'Play'} onPress={() => play(resume ? item.position : 0)} />}
              {resume && <Button large icon={icon(RotateCcw, colors.foreground)} label="From the start" onPress={() => play(0)} />}
              {(file || item.kind === 'show' || item.kind === 'season') && <Button large icon={icon(Check, colors.foreground)} label={item.watched ? 'Mark unwatched' : file ? 'Mark watched' : 'Mark all watched'} onPress={toggleWatched} />}
            </View>
            <ErrorText>{error}</ErrorText>
          </View>
        </View>
        {children.length > 0 &&
          (item.kind === 'show' ? (
            <Row title="Seasons" tiles={children.map((season, n) => <PosterTile key={season.id} item={season} onFeature={feature} autoFocus={!file && n === 0} onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(season.id) } })} />)} />
          ) : (
            <View style={{ gap: space[4] }}>
              <Text accessibilityRole="header" style={[type.title, { color: colors.foreground }]}>
                Episodes
              </Text>
              {children.map((episode, n) => (
                <Focusable
                  key={episode.id}
                  hasTVPreferredFocus={!file && n === 0}
                  accessibilityRole="button"
                  accessibilityLabel={episode.title}
                  radius={radius.md}
                  onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(episode.id) } })}
                  style={{ flexDirection: 'row', gap: space[4], paddingVertical: space[4], paddingHorizontal: space[5], backgroundColor: theme.surface }}
                >
                  <Text style={[type.body, { color: colors.muted, width: px(32) }]}>{episode.index_number ?? ''}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>{episode.title}</Text>
                    {episode.overview ? (
                      <Text numberOfLines={2} style={[type.bodySm, { color: colors.muted }]}>
                        {episode.overview}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[type.bodySm, { color: episode.watched ? colors.success : colors.muted }]}>{episode.watched ? 'Watched' : episode.position > 0 ? 'In progress' : ''}</Text>
                </Focusable>
              ))}
            </View>
          ))}
      </View>
    </Page>
  )
}
