import type { Schemas } from '@lithium/api-client'
import { initial } from '@lithium/core'
import { Image } from 'expo-image'
import { type Href, router } from 'expo-router'
import { Fragment } from 'react'
import { ScrollView, Text, TVFocusGuideView, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { Focusable } from './Focusable'
import { useMain } from './Page'
import { notesScroll } from '@/lib/scrolling'

const LABELS = { creator: 'Created by', director: 'Directed by', writer: 'Written by' } as const
/** A cast member from a provider (a title not here): no page of their own. */
export type Person = { name: string; character: string; photo: string | null }

/**
 * "Cast & crew" (web components/CastRow.tsx): who created, directed or wrote it, then the actors as a
 * row of portraits running to the screen's edges. Library credits link to their person's page;
 * a provider's `people` show the same way, unlinked.
 */
export function CastRow({ credits = [], serverKey = '', people = [] }: { credits?: Schemas['CreditEntry'][]; serverKey?: string; people?: Person[] }) {
  const { pad } = useMain()
  const actors = credits.filter((c) => c.role === 'actor')
  const crew = (['creator', 'director', 'writer'] as const).map((role) => ({ label: LABELS[role], people: credits.filter((c) => c.role === role) })).filter((g) => g.people.length)
  if (!credits.length && !people.length) return null
  const open = (id: number) => () => router.push(`/people/${encodeURIComponent(serverKey || '-')}/${id}` as Href)
  const portraits = [
    ...people.map((p) => <Portrait key={`${p.name}-${p.character}`} name={p.name} character={p.character} photo={p.photo} external />),
    ...actors.map((a) => <Portrait key={`${a.person_id}-${a.character}`} name={a.name} character={a.character} photo={a.photo_url} onPress={open(a.person_id)} />),
  ]
  return (
    <View accessibilityLabel="Cast & crew" style={{ gap: space[6] }}>
      <Text accessibilityRole="header" style={[type.title, { color: colors.foreground }]}>
        Cast &amp; crew
      </Text>
      {crew.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[8], rowGap: space[2] }}>
          {crew.map((group) => (
            <View key={group.label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
              <Text style={[type.body, { color: colors.muted }]}>{group.label}</Text>
              {group.people.map((person, i) => (
                <Fragment key={person.person_id}>
                  <Focusable accessibilityRole="link" accessibilityLabel={person.name} onPress={open(person.person_id)}>
                    {({ focused }) => <Text style={[type.body, { color: colors.foreground, textDecorationLine: focused ? 'underline' : 'none' }]}>{`${person.name}${i < group.people.length - 1 ? ',' : ''}`}</Text>}
                  </Focusable>
                </Fragment>
              ))}
            </View>
          ))}
        </View>
      )}
      {portraits.length > 0 && (
        <TVFocusGuideView autoFocus style={{ marginHorizontal: -pad }}>
          <ScrollView horizontal {...notesScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[4], paddingTop: space[2], paddingBottom: space[3], paddingHorizontal: pad }}>
            {portraits}
          </ScrollView>
        </TVFocusGuideView>
      )}
    </View>
  )
}

/** One portrait: the initial under the photo; a link to their page unless `external`. */
function Portrait({ name, character, photo, onPress, external }: { name: string; character?: string | null; photo: string | null | undefined; onPress?: () => void; external?: boolean }) {
  const theme = useTheme()
  const size = px(96)
  const body = (focused: boolean) => (
    <View style={{ width: px(128), alignItems: 'center', gap: space[3], padding: space[2] }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceRaised, transform: [{ scale: focused ? 1.05 : 1 }] }}>
        <Text style={[type.title, { color: colors.muted }]}>{initial(name)}</Text>
        {photo ? (
          external ? (
            <Image source={{ uri: photo }} style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }} contentFit="cover" />
          ) : (
            <AuthImage path={photo} width={size} style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }} />
          )
        ) : null}
      </View>
      <View style={{ alignItems: 'center' }}>
        <Text numberOfLines={2} style={[type.bodySm, { fontWeight: '500', textAlign: 'center', color: colors.foreground }]}>
          {name}
        </Text>
        {character ? (
          <Text numberOfLines={2} style={[type.label, { fontWeight: '400', textAlign: 'center', color: colors.muted }]}>
            {character}
          </Text>
        ) : null}
      </View>
    </View>
  )
  if (!onPress) return <View accessible accessibilityLabel={name}>{body(false)}</View>
  return (
    <Focusable accessibilityRole="link" accessibilityLabel={name} onPress={onPress} radius={radius.lg}>
      {({ focused }) => body(focused)}
    </Focusable>
  )
}
