import type { Schemas } from '@lithium/api-client'
import type { Found } from '@lithium/core/src/discover/cache'
import { Disc3, ExternalLink, Film, Inbox, MicVocal, Radio, Tv } from 'lucide-react-native'
import { memo, useRef } from 'react'
import { Pressable, Text, View, type ViewInstance } from 'react-native'
import { streamTargets, useLibraries } from '@/lib/libraries'
import { tick } from '@/lib/navSound'
import { canRequest } from '@/lib/requests'
import { useSession } from '@/lib/session'
import { colors, layout, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { TileFrame, useTileFocus } from './TileFrame'
import { Grid, useTileSize } from './Grid'
import { type MenuAction, openMenu, openTitle } from './ItemMenu'
import { Skeleton } from './Skeleton'
import { RatingMark, type TileState, TileBadge, WatchedMark } from './TileBadge'

const FALLBACK = { movie: Film, show: Tv, album: Disc3, artist: MicVocal } as const

export type TileStatus = {
  here: boolean
  /** The person watched it (here, or as a stream): a check instead of a pill. */
  watched?: boolean
  request?: Schemas['RequestState']
  /** A streaming copy: it streams, or is being checked. */
  stream?: 'stream' | 'checking'
}

/** What can be done with a provider title from its tile or calendar line: open it, ask for it, stream it (web DiscoverTile/CalendarEntry). */
export function useTitleActions(title: Found, { here, request, stream }: TileStatus): MenuAction[] {
  const { user } = useSession()
  const libraries = useLibraries()
  const asked = !!request && request !== 'refused'
  return [
    { label: 'Open', icon: ExternalLink, onSelect: () => openTitle(title.ref) },
    // A stream doesn't stop asking for a copy of one's own.
    ...(!here && !asked && canRequest(user) ? [{ label: 'Request to add', icon: Inbox, onSelect: () => openTitle(title.ref, 'request') }] : []),
    ...(!here && !stream ? streamTargets(libraries, title.kind).map((library) => ({ label: `Add to ${library.name}`, icon: Radio, onSelect: () => openTitle(title.ref, 'stream', library.id) })) : []),
  ]
}

/**
 * A title from a provider (web components/DiscoverTile.tsx in TV mode): the tile grows to 105% with the
 * ring, round for artists, square for albums; its pill says whether it's here, streams or was asked for.
 * It opens the title's page (the library's copy when here); holding select opens its menu.
 */
export const DiscoverTile = memo(function DiscoverTile({ title, status, day, onFeature, autoFocus }: { title: Found; status: TileStatus; /** The day it comes out ("Today", "Wed"…), marked on the artwork. */ day?: string; onFeature?: (title: Found, on: boolean) => void; autoFocus?: boolean }) {
  const self = useRef<ViewInstance>(null)
  const look = useTileFocus()
  const actions = useTitleActions(title, status)
  const square = title.kind === 'album' || title.kind === 'artist'
  const width = useTileSize(square ? 1 : 2 / 3)
  const round = title.kind === 'artist'
  const corner = round ? radius.full : radius.lg
  const Fallback = FALLBACK[title.kind] ?? Film
  const { here, watched, request, stream } = status
  const badge: TileState | null = watched ? null : here ? 'available' : (stream ?? (request && request !== 'refused' ? 'requested' : null))
  return (
    <Pressable
      focusable
      ref={self}
      hasTVPreferredFocus={autoFocus}
      accessibilityRole="link"
      accessibilityLabel={title.title}
      onPress={() => openTitle(title.ref)}
      onLongPress={() => openMenu(actions, self.current)}
      onFocus={() => {
        look.focus(true)
        tick()
        onFeature?.(title, true)
      }}
      onBlur={() => {
        look.focus(false)
        onFeature?.(title, false)
      }}
      style={{ width, gap: space[3] }}
    >
      <TileFrame state={look} width={width} aspectRatio={square ? 1 : 2 / 3} corner={corner}>
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <Fallback size={px(32)} color={colors.muted} style={{ opacity: 0.6 }} />
          </View>
          {title.poster ? <AuthImage path={title.poster} width={width} style={{ width: '100%', height: '100%' }} accessibilityLabel={title.title} /> : null}
          {day ? (
            <View style={{ position: 'absolute', left: space[2], top: space[2], borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', paddingHorizontal: space[2], paddingVertical: space[0.5] }}>
              <Text style={{ fontSize: px(11.2), lineHeight: px(16), fontWeight: '500', letterSpacing: 0.025 * px(11.2), color: 'rgba(255,255,255,0.9)' }}>{day}</Text>
            </View>
          ) : null}
          {watched && <WatchedMark />}
          {badge && <TileBadge state={badge} corner />}
          <RatingMark rating={title.rating} />
      </TileFrame>
      <View style={{ paddingHorizontal: space[0.5] }}>
        <Text numberOfLines={1} style={[type.body, { color: colors.foreground, fontWeight: '500', textAlign: round ? 'center' : 'left' }]}>
          {title.title}
        </Text>
        {title.subtitle ? (
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted, textAlign: round ? 'center' : 'left' }]}>
            {title.subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  )
})

/** Provider titles in the web's grid (search results, a row's page); the first takes the focus on arrival. */
export function TileGrid({ titles, status, onFeature, landing = false }: { titles: Found[]; status: (title: Found) => TileStatus; onFeature?: (title: Found, on: boolean) => void; landing?: boolean }) {
  return (
    <Grid>
      {titles.map((t, i) => (
        <DiscoverTile key={t.ref} title={t} status={status(t)} onFeature={onFeature} autoFocus={landing && i === 0} />
      ))}
    </Grid>
  )
}

/** Placeholder tiles while titles load (web DiscoverGrid `Tiles`). */
export function Tiles({ row = false }: { row?: boolean }) {
  const tiles = [1, 2, 3, 4, 5, 6].map((m) => <Skeleton key={m} style={{ aspectRatio: 2 / 3, borderRadius: radius.lg, ...(row ? { width: layout.rowTile } : {}) }} />)
  return row ? <View style={{ flexDirection: 'row', gap: space[6], overflow: 'hidden' }}>{tiles}</View> : <Grid>{tiles}</Grid>
}
