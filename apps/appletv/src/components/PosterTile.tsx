import type { Schemas } from '@lithium/api-client'
import { episodeCode, plural, rtCaption, titleRef } from '@lithium/core'
import { effects, motion } from '@lithium/tokens'
import { Check, Clapperboard, Film, Music, Radio, Tv } from 'lucide-react-native'
import { memo, type ReactNode, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { tick } from '@/lib/navSound'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { Ring } from './Focusable'
import { useTileSize } from './Grid'
import { useTheme } from '@/lib/artwork'
import { ServerScope, useSession } from '@/lib/session'
import { itemActions, openMenu, openTitle } from './ItemMenu'
import { streamState, TileBadge } from './TileBadge'
import { useLibraries } from '@/lib/libraries'

type Item = Schemas['Item']

const FALLBACK = { movie: Film, show: Tv, season: Tv, episode: Tv, artist: Music, album: Music, track: Music, video: Clapperboard, station: Radio, mix: Radio } as const
const MUSIC = ['artist', 'album', 'track', 'station', 'mix']

/**
 * A focusable artwork tile (web components/PosterTile.tsx in TV mode): the frame grows to 105% over
 * 200 ms with the accent ring, the poster lift, the watched check or unwatched count, the resume bar;
 * 2:3, 1:1 (music) or 16:9 (episodes, videos); the title and a muted caption below. It opens the
 * item's title page (`reference`, else its own; a track's is its album's) unless `onPress` says
 * otherwise; holding select opens its menu (web ItemContextMenu's long press).
 */
export const PosterTile = memo(function PosterTile(props: TileProps) {
  // A tile of another server than the page's (Home, Search) reads, opens and acts on that server.
  return props.server ? (
    <ServerScope server={props.server}>
      <Tile {...props} />
    </ServerScope>
  ) : (
    <Tile {...props} />
  )
})

type TileProps = {
  item: Item
  /** The server the item is on (its key), when not the page's. */
  server?: string
  onPress?: () => void
  /** The title page it opens, when not its own (a season of a show opened by provider id). */
  reference?: string
  /** Focus came (`true`) or went: the page features the item (useFocusArtwork), on its server. */
  onFeature?: (item: Item, on: boolean, server: string) => void
  /** The drawn width: the row's or grid's (TileWidth) unless given. */
  width?: number
  subtitle?: string
  /** Drawn over the poster's bottom-left corner (viewer avatars). */
  badges?: ReactNode
  /** Off where the person's own progress isn't the point (Top watched). */
  showProgress?: boolean
  autoFocus?: boolean
  /** In place of the poster (a radio's mosaic). */
  cover?: ReactNode
  /** What it says to VoiceOver, when not its name ("Play …" for what plays at once). */
  accessibilityLabel?: string
}

function Tile({
  item,
  onPress,
  reference,
  onFeature,
  width: given,
  subtitle,
  badges,
  showProgress = true,
  autoFocus,
  cover,
  accessibilityLabel,
}: TileProps) {
  const { api, key } = useSession()
  const self = useRef<View>(null)
  const ref = reference ?? (item.kind === 'track' && item.parent_id != null ? `s-${key}-${item.parent_id}` : titleRef(item, key))
  const [focused, setFocused] = useState(false)
  const grow = useSharedValue(1)
  useEffect(() => {
    grow.value = withTiming(focused ? effects.focusScale : 1, { duration: motion.base })
  }, [focused, grow])
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: grow.value }] }))

  // An episode shows as its show: the season's poster (else the show's), the show's name, which episode below.
  const asShow = item.kind === 'episode' && !!item.show_title
  const poster = asShow ? item.show_poster_url : item.poster_url
  const name = asShow ? item.show_title! : item.title
  const aspect = MUSIC.includes(item.kind) ? 1 : !asShow && ['episode', 'video'].includes(item.kind) ? 16 / 9 : 2 / 3
  const inherited = useTileSize(aspect)
  // A streaming library's title, unless the person has their own copy (its stream_state); its seasons and
  // episodes, which have no state of their own: from a library of indexers (web PosterTile).
  const libraries = useLibraries()
  const stream = streamState(item) ?? (item.parent_id != null && libraries.find((l) => l.id === item.library_id)?.source === 'indexers' ? 'stream' : null)
  const width = given ?? inherited
  const Fallback = FALLBACK[item.kind]
  const marks = !MUSIC.includes(item.kind)
  const { position, duration, watched } = item
  const progress = marks && showProgress && !watched && position > 0 && duration ? Math.min(100, (position / duration) * 100) : null
  const caption =
    subtitle ??
    (asShow
      ? [episodeCode(item.season_number, item.index_number), item.title].filter(Boolean).join(' · ')
      : item.year
        ? String(item.year)
        : item.child_count
          ? plural(item.child_count, item.kind === 'show' ? 'season' : 'item')
          : '')
  const captionLine = [caption, !subtitle && !asShow ? rtCaption(item.scores) : null].filter(Boolean).join(' · ')
  const height = width / aspect

  return (
    <Pressable
      focusable
      hasTVPreferredFocus={autoFocus}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel ?? name}
      ref={self}
      onPress={onPress ?? (() => openTitle(ref))}
      onLongPress={() => openMenu(itemActions(api, item, key, ref), self.current)}
      onFocus={() => {
        setFocused(true)
        tick()
        onFeature?.(item, true, key)
      }}
      onBlur={() => {
        setFocused(false)
        onFeature?.(item, false, key)
      }}
      style={{ width, gap: space[3] }}
    >
      <Animated.View style={[{ width, height, borderRadius: radius.lg, boxShadow: `0 ${px(8)}px ${px(24)}px ${px(-12)}px rgba(0,0,0,0.6)` }, lift]}>
        <Ground>
          {cover ?? (poster ? (
            <AuthImage path={poster} width={width} style={{ width: '100%', height: '100%' }} accessibilityLabel={name} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[4], gap: space[3] }}>
              {/* A station without a logo is a bare radio, as on the web (its name is under the tile). */}
              <Fallback size={px(item.kind === 'station' ? 40 : 32)} color={colors.muted} style={{ opacity: 0.6 }} />
              {item.kind !== 'station' && <Text style={[type.bodySm, { color: colors.muted, textAlign: 'center' }]}>{name}</Text>}
            </View>
          ))}
          {!marks ? null : watched ? (
            <View accessibilityLabel="Watched" style={[pill, { width: px(24), height: px(24), alignItems: 'center', justifyContent: 'center' }]}>
              <Check size={px(16)} color="#fff" />
            </View>
          ) : item.unwatched_count ? (
            <View accessibilityLabel={`${item.unwatched_count} unwatched`} style={[pill, { paddingHorizontal: space[2], paddingVertical: space[0.5] }]}>
              <Text style={[type.label, { color: '#fff', fontWeight: '600' }]}>{item.unwatched_count}</Text>
            </View>
          ) : null}
          {(badges || stream) && (
            <View style={{ position: 'absolute', left: space[2], bottom: space[2], flexDirection: 'row', alignItems: 'center', gap: space[1.5] }}>
              {stream && <TileBadge state={stream} />}
              {badges}
            </View>
          )}
          {progress !== null && (
            <View accessibilityRole="progressbar" accessibilityLabel="Watched so far" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: space[1], backgroundColor: 'rgba(0,0,0,0.5)' }}>
              <Accent style={{ width: `${progress}%`, height: '100%' }} />
            </View>
          )}
        </Ground>
        {focused && <Ring radius={radius.lg} />}
      </Animated.View>
      <View style={{ paddingHorizontal: space[0.5] }}>
        <Text numberOfLines={1} style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>
          {name}
        </Text>
        {captionLine ? (
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
            {captionLine}
          </Text>
        ) : null}
      </View>
    </Pressable>
  )
}

// The theme's colours, read in these leaves alone: a new artwork palette (each focus move on Home)
// redraws them, not every tile of the page.
export function Ground({ corner = radius.lg, children }: { corner?: number; children: ReactNode }) {
  const { surfaceRaised } = useTheme()
  return <View style={{ flex: 1, borderRadius: corner, overflow: 'hidden', backgroundColor: surfaceRaised }}>{children}</View>
}
function Accent({ style }: { style: ViewStyle }) {
  const { accent } = useTheme()
  return <View style={[style, { backgroundColor: accent }]} />
}

/** The round black-70% marks at the top right (web TileBadge). */
const pill = { position: 'absolute', top: space[2], right: space[2], borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.7)' } as const
