import { formatScore } from '@lithium/core'
import { Text, View } from 'react-native'
import Svg, { Circle, Ellipse, Path, Rect, Text as SvgText } from 'react-native-svg'
import { useTheme } from '@/lib/artwork'
import { scoreIcons } from '@/lib/ratings'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

type Score = { source: string; value: number; max: number; votes?: number | null }

/** Scores as chips (web components/ScoreChips.tsx): the source's mark and the score; sources without a mark, or with Rating icons off, keep their name. */
export function ScoreChips({ scores }: { scores: Score[] }) {
  const theme = useTheme()
  const icons = scoreIcons.use()
  if (!scores.length) return null
  return (
    <View accessibilityLabel="Scores" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {scores.map((score) => {
        const chip = formatScore(score)
        const icon = <ScoreIcon source={score.source} value={score.value} />
        const marked = icons && ['imdb', 'tmdb', 'tvmaze', 'rotten_tomatoes', 'metacritic'].includes(score.source)
        return (
          <View key={score.source} accessible accessibilityLabel={`${chip.source} ${chip.value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space[1.5], borderRadius: radius.full, backgroundColor: withAlpha(theme.surfaceRaised, 0.8), paddingHorizontal: space[3], paddingVertical: space[1] }}>
            {marked ? icon : <Text style={[type.bodySm, { color: colors.muted }]}>{chip.source}</Text>}
            <Text style={[type.bodySm, { fontWeight: '600', color: colors.foreground }]}>{chip.value}</Text>
          </View>
        )
      })}
    </View>
  )
}

/** A rounded tag with a short word, for sources best known by their name (web ScoreIcon). */
function Tag({ text, fill, ink, width }: { text: string; fill: string; ink: string; width: number }) {
  const h = px(18)
  return (
    <Svg width={(h * width) / 18} height={h} viewBox={`0 0 ${width} 18`}>
      <Rect width={width} height={18} rx={4} fill={fill} />
      <SvgText x={width / 2} y={13} textAnchor="middle" fontSize={11} fontWeight="800" fill={ink}>
        {text}
      </SvgText>
    </Svg>
  )
}

const metaFill = (value: number) => (value > 60 ? '#3fa34d' : value >= 40 ? '#e6b422' : '#d9443a')

/** The web's marks for score sources, drawn for Lithium (not the providers' logos). */
function ScoreIcon({ source, value }: { source: string; value: number }) {
  switch (source) {
    case 'imdb':
      return <Tag text="IMDb" fill="#f5c518" ink="#111" width={36} />
    case 'tmdb':
      return <Tag text="TMDB" fill="#0d9fb3" ink="#fff" width={38} />
    case 'tvmaze':
      return <Tag text="TV" fill="#2c8c83" ink="#fff" width={22} />
    case 'rotten_tomatoes':
      return value >= 60 ? (
        <Svg width={px(20)} height={px(20)} viewBox="0 0 20 20">
          <Circle cx={10} cy={11.5} r={7.5} fill="#e5392b" />
          <Path d="M10 5.2c-1.6-1.9-3.6-2-4.6-1.4 1.3.3 2.2 1 2.6 2-1.6-.2-2.9.3-3.5 1.2 1.8-.4 3.6-.1 5.5.6 1.9-.7 3.7-1 5.5-.6-.6-.9-1.9-1.4-3.5-1.2.4-1 1.3-1.7 2.6-2-1-.6-3-.5-4.6 1.4Z" fill="#3c9a3f" />
          <Ellipse cx={7} cy={9.5} rx={1.6} ry={1} fill="#fff" opacity={0.35} />
        </Svg>
      ) : (
        <Svg width={px(20)} height={px(20)} viewBox="0 0 20 20">
          <Path d="M10 2.5l1.6 3.4 3.4-2.1-.6 3.9 3.9.3-2.9 2.6 2.9 2.4-3.9.6.9 3.8-3.6-1.7L10 18l-1.7-2.3-3.6 1.7.9-3.8-3.9-.6 2.9-2.4L1.7 8l3.9-.3L5 3.8l3.4 2.1Z" fill="#6aaa3a" />
        </Svg>
      )
    case 'metacritic':
      return (
        <Svg width={px(18)} height={px(18)} viewBox="0 0 18 18">
          <Rect width={18} height={18} rx={4} fill={metaFill(value)} />
          <SvgText x={9} y={13} textAnchor="middle" fontSize={11} fontWeight="800" fill="#fff">
            M
          </SvgText>
        </Svg>
      )
    default:
      return null
  }
}
