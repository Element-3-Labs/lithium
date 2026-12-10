import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Radio } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { PosterTile } from '@/components/PosterTile'
import { Row } from '@/components/Row'
import { startRadio } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, layout, px } from '@/theme'

type Suggested = Schemas['SuggestedRadio']

/** A radio's cover (web components/radio/Mosaic.tsx): a 2×2 mosaic of its albums' covers (fewer repeat), else a radio. */
export function Mosaic({ albums, width }: { albums: number[]; width: number }) {
  if (!albums.length)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Radio size={px(40)} color={colors.muted} style={{ opacity: 0.6 }} />
      </View>
    )
  return (
    <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
      {[0, 1, 2, 3].map((n) => (
        <AuthImage key={n} path={`/api/v1/items/${albums[n % albums.length]}/images/poster?v=0`} width={width / 2} style={{ width: '50%', height: '50%' }} />
      ))}
    </View>
  )
}

/**
 * "Made for you" (web components/radio/MadeForYou.tsx): radios the server picks from what the person
 * plays, first on a radio library's page; selecting one plays it. Saving one into the library is for
 * admins, in the web. The first tile takes the focus when the page opens (`autoFocus`).
 */
/** `onShown`: whether the row has radios, so the page's grid leaves the first focus to it. `onFeature`: a tile got or lost the focus; it tints the page with its first album's colours. */
export function MadeForYou({ autoFocus, onFeature, onShown }: { autoFocus: boolean; onFeature: (item: Schemas['Item'], on: boolean) => void; onShown: (shown: boolean) => void }) {
  const { api, key } = useSession()
  const [radios, setRadios] = useState<Suggested[]>([])
  useEffect(() => {
    let live = true
    unwrap(api.GET('/api/v1/radio/suggested')).then(
      (found) => {
        if (!live) return
        setRadios(found)
        onShown(found.length > 0)
      },
      () => {
        if (!live) return
        setRadios([])
        onShown(false)
      },
    )
    return () => {
      live = false
    }
  }, [api])
  if (!radios.length) return null
  return (
    <Row
      title="Made for you"
      tiles={radios.map((radio, i) => (
        <PosterTile
          key={radio.key}
          // shortcut: a stand-in item (only what the tile and the page's tint read); a tile of its own would take the radio itself.
          item={{ id: 0, kind: 'mix', title: radio.title, genres: [], poster_url: null, colors: radio.colors } as unknown as Schemas['Item']}
          subtitle="Radio"
          accessibilityLabel={`Play ${radio.title}`}
          cover={<Mosaic albums={radio.cover_ids} width={layout.rowTile * 1.5} />}
          autoFocus={autoFocus && i === 0}
          onFeature={onFeature}
          onPress={() => startRadio(api, key, { suggested: radio.key }, radio.title)}
        />
      ))}
    />
  )
}
