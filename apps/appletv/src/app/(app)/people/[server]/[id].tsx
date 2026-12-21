import type { Schemas } from '@lithium/api-client'
import { initial, plural, unwrap } from '@lithium/core'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Grid } from '@/components/Grid'
import { Page } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Reveal, Skeleton } from '@/components/Skeleton'
import { ErrorText } from '@/components/ui'
import { ThemedView, useFocusArtwork } from '@/lib/artwork'
import { ServerScope, useSession } from '@/lib/session'
import { ItemMenuButton } from '@/components/ItemMenu'
import { linkActions } from '@/components/ShareLink'
import { colors, px, radius, space, type } from '@/theme'

const roleLabel = (role: Schemas['PersonRole']) =>
  role.role === 'actor' ? (role.character ? `as ${role.character}` : 'Actor') : { director: 'Director', writer: 'Writer', creator: 'Creator' }[role.role]

/**
 * A person (web pages/people/[server]/[id].tsx): their photo, name and count, then their movies and
 * shows with their roles. Inside, `useSession()` is the person's server: its tiles and pictures are its.
 */
export default function Screen() {
  const { server } = useLocalSearchParams<{ server: string }>()
  return (
    <ServerScope server={server}>
      <Person />
    </ServerScope>
  )
}

function Person() {
  const { id } = useLocalSearchParams<{ server: string; id: string }>()
  const { api, key } = useSession()
  const { feature } = useFocusArtwork()
  const [person, setPerson] = useState<Schemas['Person'] | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setNotFound(false)
    void unwrap(api.GET('/api/v1/people/{id}', { params: { path: { id: Number(id) } } })).then(setPerson, (e: { status?: number; message: string }) => (e.status === 404 ? setNotFound(true) : setError(e.message)))
  }, [api, id])

  if (notFound)
    return (
      <Page>
        <ThemedView style={{ borderRadius: radius.xl, padding: space[10] }}>
          <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
            Nobody to show here
          </Text>
          <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>This person isn’t in anything you can watch on this server.</Text>
        </ThemedView>
      </Page>
    )

  if (!person)
    return (
      <Page>
        <ErrorText>{error}</ErrorText>
        {!error && (
          <View accessibilityState={{ busy: true }} style={{ flexDirection: 'row', alignItems: 'center', gap: space[8] }}>
            <Skeleton style={{ width: px(160), height: px(160), borderRadius: radius.full }} />
            <Skeleton style={{ width: px(288), height: px(48) }} />
          </View>
        )}
      </Page>
    )

  const groups = [
    { title: 'Movies', credits: person.credits.filter((c) => c.item.kind === 'movie') },
    { title: 'Shows', credits: person.credits.filter((c) => c.item.kind === 'show') },
  ].filter((g) => g.credits.length)
  const size = px(160)

  const links = linkActions(key, `/people/${key}/${id}`, person.name, false)
  return (
    <Page>
      <Reveal style={{ gap: space[12] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] }}>
          <View style={{ width: size, height: size, borderRadius: size / 2, boxShadow: `0 ${px(24)}px ${px(48)}px ${px(-16)}px rgba(0,0,0,0.7)` }}>
            <ThemedView surface="surfaceRaised" style={{ flex: 1, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={[type.display, { color: colors.muted }]}>{initial(person.name)}</Text>
              {person.photo_url && <AuthImage path={person.photo_url} width={size} accessibilityLabel={person.name} style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }} />}
            </ThemedView>
          </View>
          <View>
            <Text accessibilityRole="header" style={[type.display, { color: colors.foreground }]}>
              {person.name}
            </Text>
            <Text style={[type.body, { marginTop: space[3], color: colors.muted }]}>In {plural(person.credits.length, 'title')} on this server</Text>
          </View>
          {links.length > 0 && <ItemMenuButton actions={links} />}
        </View>

        {groups.map((group, g) => (
          <View key={group.title} accessibilityLabel={group.title}>
            <Text accessibilityRole="header" style={[type.title, { marginBottom: space[6], color: colors.foreground }]}>
              {group.title}
            </Text>
            <Grid rowGap={space[10]}>
              {group.credits.map((credit, i) => (
                <View key={credit.item.id} style={{ gap: space[1] }}>
                  <PosterTile item={credit.item} autoFocus={g === 0 && i === 0} onFeature={feature} />
                  <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
                    {credit.roles.map(roleLabel).join(' · ')}
                  </Text>
                </View>
              ))}
            </Grid>
          </View>
        ))}
      </Reveal>
    </Page>
  )
}
