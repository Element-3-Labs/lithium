import { Clock, Heart, ListMusic, Sparkles } from 'lucide-react-native'
import { View, type ViewStyle } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, radius } from '@/theme'
import { AuthImage } from './AuthImage'

/** A playlist kind's icon (for playlists without covers). */
export const PLAYLIST_ICONS = { favorites: Heart, later: Clock, smart: Sparkles, manual: ListMusic } as const

/** A playlist's cover (web components/playlists/PlaylistCover.tsx): four posters in a square when it has them, else its first, else its kind's icon. */
export function PlaylistCover({ covers, kind, width, style }: { covers: string[]; kind: string; width: number; style?: ViewStyle }) {
  const theme = useTheme()
  const Icon = PLAYLIST_ICONS[kind as keyof typeof PLAYLIST_ICONS] ?? ListMusic
  const shown = covers.length >= 4 ? covers.slice(0, 4) : covers.slice(0, 1)
  const cell = shown.length === 4 ? width / 2 : width
  return (
    <View accessibilityElementsHidden style={[{ width, height: width, flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden', borderRadius: radius.lg, backgroundColor: theme.surfaceRaised }, style]}>
      {shown.length ? (
        shown.map((src) => <AuthImage key={src} path={src} width={cell} style={{ width: cell, height: cell }} />)
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={width / 3} color={colors.muted} />
        </View>
      )}
    </View>
  )
}
