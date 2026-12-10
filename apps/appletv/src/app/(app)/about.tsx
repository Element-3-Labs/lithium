import { unwrap } from '@lithium/core'
import Constants from 'expo-constants'
import { Heart, Share2 } from 'lucide-react-native'
import { type ReactNode, useEffect, useState } from 'react'
import { Image, Platform, Text, View } from 'react-native'
import { Page } from '@/components/Page'
import { QrLink } from '@/components/QrLink'
import { Button } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { appVersion } from '@/lib/feedback'
import { useServers } from '@/lib/session'
import { shareOpen, sponsorOpen } from '@/lib/sponsor'
import { colors, px, radius, space, type } from '@/theme'

const repo = 'https://github.com/Element-3-Labs/lithium'

/**
 * What this app is (web pages/about.tsx): its version and build, where it runs, and the version of each
 * signed-in server; the links are QR codes to open on a phone. No "Check for updates": the App Store
 * updates this app. Unlike the web in TV mode, Sponsor and Share stay here: it's their only place on Apple TV.
 */
export default function About() {
  useArtwork(null)
  const { inUse, apiFor } = useServers()
  const theme = useTheme()
  const version = appVersion()
  const servers = inUse.filter((s) => s.user)
  const keys = servers.map((s) => s.key).join()
  const [versions, setVersions] = useState<Record<string, string>>({})
  useEffect(() => {
    let live = true
    for (const s of servers)
      unwrap(apiFor(s.key).GET('/api/v1/diagnostics')).then(
        (d) => live && setVersions((all) => ({ ...all, [s.key]: `${d.version} · ${d.os} ${d.arch}` })),
        () => live && setVersions((all) => ({ ...all, [s.key]: 'Not reachable' })),
      )
    return () => void (live = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the list of servers
  }, [keys, apiFor])

  // Set by app.config.js at build time, as the web's vite.config.ts does.
  const extra = Constants.expoConfig?.extra as { commit?: string; built?: string } | undefined
  const built = new Date(extra?.built ?? '')
  const app: [string, string][] = [
    ['Version', version],
    ['Commit', extra?.commit ?? 'unknown'],
    ['Built', isNaN(built.getTime()) ? 'unknown' : built.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })],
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
          {/* Three columns across the box (608 wide inside), each address wrapping under its code. */}
          <View style={{ marginTop: space[6], flexDirection: 'row', gap: space[6] }}>
            {[
              [`https://lithium.stream/changelog/#v${version}`, `What’s new in ${version}`],
              [repo, 'Source code'],
              [`${repo}/blob/main/LICENSE`, 'License: Apache 2.0'],
            ].map(([url, label]) => (
              <View key={url} style={{ width: px(184) }}>
                <QrLink url={url!} label={label!} size={px(112)} />
              </View>
            ))}
          </View>
        </View>
        {servers.length > 0 && (
          <View accessibilityLabel="Your servers" style={box}>
            <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
              Your servers
            </Text>
            <Rows rows={servers.map((s) => [s.name || 'Unnamed server', versions[s.key] ?? '…'])} />
          </View>
        )}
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
