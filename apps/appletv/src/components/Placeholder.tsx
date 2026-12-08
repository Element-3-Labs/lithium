import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useArtwork } from '@/lib/artwork'
import { colors, space, type } from '@/theme'
import { Page, PageTitle } from './Page'

// shortcut: pages the later Apple TV phases build (search, discover, calendar, requests, playlists, settings);
// each becomes its web page's twin then.
export function Placeholder({ title, children }: { title: string; children?: ReactNode }) {
  useArtwork(null)
  return (
    <Page>
      <View style={{ gap: space[2] }}>
        <PageTitle>{title}</PageTitle>
        <Text style={[type.body, { color: colors.muted }]}>Not on Apple TV yet: open it in Lithium on another device.</Text>
      </View>
      {children && <View style={{ marginTop: space[8], gap: space[4], alignItems: 'flex-start' }}>{children}</View>}
    </Page>
  )
}
