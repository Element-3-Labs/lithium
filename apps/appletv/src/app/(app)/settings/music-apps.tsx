import type { Schemas } from '@lithium/api-client'
import { ApiError, timeAgo, unwrap } from '@lithium/core'
import { KeyRound } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { ListeningHistory } from '@/components/settings/ListeningHistory'
import { CardGrid, Muted, perServer, SettingsCard, SettingsLayout } from '@/components/settings/Settings'
import { Button } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

/** One sign-in detail, to read off the screen (web: a read-only field with Copy; a TV has no clipboard). */
function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ gap: space[2] }}>
      <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{label}</Text>
      <Text selectable style={[type.body, { color: colors.foreground, fontFamily: mono ? 'Menlo' : undefined }]}>
        {value}
      </Text>
    </View>
  )
}

/** web pages/settings/music-apps.tsx, of the server chosen in "Settings for": the person's music app password for Subsonic and Jellyfin apps on their phone or computer. */
export default perServer(Screen)

function Screen() {
  const { api, server } = useSession()
  const theme = useTheme()
  const [access, setAccess] = useState<Schemas['SubsonicAccess'] | null>(null)
  const [password, setPassword] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setAccess(await unwrap(api.GET('/api/v1/me/subsonic')))
      setFailed(null)
    } catch (e) {
      // A server from before music apps doesn't know the route.
      setFailed(e instanceof ApiError && e.status === 404 ? 'This server doesn’t offer music apps yet. Update Lithium on it, then come back here.' : (e as Error).message)
    }
  }, [api])
  useEffect(() => void load(), [load])

  async function make() {
    try {
      const made = await unwrap(api.POST('/api/v1/me/subsonic'))
      setPassword(made.password)
      setAccess(made)
    } catch (e) {
      notice.set((e as Error).message)
    }
  }
  async function turnOff() {
    try {
      await unwrap(api.DELETE('/api/v1/me/subsonic'))
      setPassword(null)
      await load()
      notice.set('Music apps can’t sign in anymore')
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  const address = server ?? ''
  const status = !access ? '' : access.enabled ? `On · ${access.last_used_at ? `last used ${timeAgo(access.last_used_at)}` : 'not used yet'}` : 'Off'
  return (
    <SettingsLayout title="Music apps" description="Play your music in apps made for Subsonic or Jellyfin servers. They sign in with a music app password, never your Lithium password." cards>
      <CardGrid>
        <SettingsCard icon={KeyRound} title="Sign-in details" scope="account" status={status} defaultOpen>
          {failed && (
            <Text accessibilityRole="alert" style={[type.bodySm, { color: colors.muted }]}>
              {failed}
            </Text>
          )}
          {access && (
            <View style={{ gap: space[6] }}>
              <Muted>In the app, add a server with these details. It works on your home network, or through your own web address for this server. Lithium’s remote access doesn’t reach these apps.</Muted>
              <View style={{ gap: space[2] }}>
                <Detail label="Subsonic server address" value={address} />
                <Muted>Works with Symfonium, Feishin, Tempo, Substreamer and Amperfy: add a Subsonic (or Navidrome) server.</Muted>
              </View>
              <View style={{ gap: space[2] }}>
                <Detail label="Jellyfin server address" value={address} />
                <Muted>Works with Finamp, Manet, Feishin and Music Assistant: add a Jellyfin server.</Muted>
              </View>
              <Detail label="Username" value={access.username} />
              {password ? (
                <View style={{ gap: space[2], borderRadius: radius.lg, backgroundColor: theme.background, padding: space[5] }}>
                  <Detail label="Music app password" value={password} mono />
                  <Muted>Note it now: it’s shown only this once. Anyone who has it can play your music.</Muted>
                </View>
              ) : access.enabled ? (
                <Muted>
                  Your music app password was made {timeAgo(access.created_at ?? '')}
                  {access.last_used_at ? `, and an app last used it ${timeAgo(access.last_used_at)}.` : '. No app has used it yet.'} Lost it? Make a new one: apps using the old one need the new one.
                </Muted>
              ) : (
                <Muted>Make a music app password, then enter it in the app. Subsonic and Jellyfin apps use the same one.</Muted>
              )}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
                <Button primary={!access.enabled} label={access.enabled ? 'Make a new password' : 'Make a password'} autoFocus onPress={() => void make()} />
                {access.enabled && <Button ghost label="Turn off" onPress={() => void turnOff()} />}
              </View>
            </View>
          )}
        </SettingsCard>
        <ListeningHistory />
      </CardGrid>
      <View style={{ marginTop: space[8], alignItems: 'flex-start', gap: space[4] }}>
        <Text style={[type.bodySm, { color: colors.muted }]}>Which apps work, and what they can do: the documentation.</Text>
        <QrLink url={`https://lithium.stream/docs/music-apps/#server=${encodeURIComponent(address)}`} label="The documentation" size={px(128)} />
      </View>
    </SettingsLayout>
  )
}
