import { unwrap } from '@lithium/core'
import { Heart, Share2 } from 'lucide-react-native'
import { type ReactNode, useEffect, useState } from 'react'
import { Image, Platform, Text, View } from 'react-native'
import { Page } from '@/components/Page'
import { Button } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { appVersion } from '@/lib/feedback'
import { useSession } from '@/lib/session'
import { shareOpen, sponsorOpen } from '@/lib/sponsor'
import { colors, px, radius, space, type } from '@/theme'

/**
 * What this app is (web pages/about.tsx): its version, where it runs, and the server's version.
 * No "Check for updates": the App Store updates this app, on its own when the TV allows it.
 * shortcut: no commit or build date; the web gets them from its build, which this app's doesn't pass yet.
 */
export default function About() {
  useArtwork(null)
  const { api, serverName } = useSession()
  const theme = useTheme()
  const version = appVersion()
  const [server, setServer] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    unwrap(api.GET('/api/v1/diagnostics')).then(
      (d) => live && setServer(`${d.version} · ${d.os} ${d.arch}`),
      () => live && setServer('Not reachable'),
    )
    return () => void (live = false)
  }, [api])

  const app: [string, string][] = [
    ['Version', version],
    ['Runs on', `Apple TV · tvOS ${Platform.Version}`],
    ['App', 'Lithium app'],
    ['Build', __DEV__ ? 'development' : 'production'],
  ]
  const box = { borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[8] }
  return (
    <Page>
      <View style={{ width: '100%', maxWidth: px(672), alignSelf: 'center', gap: space[6] }}>
        <View style={box}>
          <Image source={require('../../../assets/images/logo.png')} style={{ width: px(64), height: px(64), marginBottom: space[4] }} />
          <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), color: colors.foreground }]}>
            Lithium {version}
          </Text>
          <Text style={[type.body, { marginTop: space[1], color: colors.muted }]}>Beta · your media, your server.</Text>
          <View style={{ marginTop: space[5], flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            <Button primary autoFocus label="Sponsor Lithium" icon={<Heart size={px(16)} color={theme.accentForeground} />} onPress={() => sponsorOpen.set(true)} />
            <Button label="Share Lithium" icon={<Share2 size={px(16)} color={colors.foreground} />} onPress={() => shareOpen.set(true)} />
          </View>
          <Rows rows={app} />
          <Text style={[type.bodySm, { marginTop: space[6], color: colors.muted }]}>
            What’s new in {version}: lithium.stream/changelog · Source code: github.com/Element-3-Labs/lithium · License: Apache 2.0
          </Text>
        </View>
        <View accessibilityLabel="Your servers" style={box}>
          <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
            Your servers
          </Text>
          <Rows rows={[[serverName || 'Unnamed server', server ?? '…']]} />
        </View>
      </View>
    </Page>
  )
}

/** The web's `<dl>`: muted terms, monospaced values. */
function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <View style={{ marginTop: space[6], gap: space[2] }}>
      {rows.map(([term, value]) => (
        <View key={term} accessible accessibilityLabel={`${term}: ${value}`} style={{ flexDirection: 'row', gap: space[6] }}>
          <Text style={[type.bodySm, { minWidth: px(96), color: colors.muted }]}>{term}</Text>
          <Text style={[type.bodySm, { flex: 1, fontFamily: 'Menlo', color: colors.foreground }]}>{value}</Text>
        </View>
      ))}
    </View>
  )
}
