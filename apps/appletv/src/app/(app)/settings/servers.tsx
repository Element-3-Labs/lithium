import { router } from 'expo-router'
import { Plus, Smartphone, Unplug } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { LinkDeviceDialog } from '@/components/settings/LinkDeviceDialog'
import { ListRow, Muted, SettingsLayout, ToneButton } from '@/components/settings/Settings'
import { Switch } from '@/components/Switch'
import { Button, Dialog } from '@/components/ui'
import { downMessages, loadDownMessages } from '@/lib/downMessages'
import type { ServerEntry } from '@/lib/servers'
import { useServers } from '@/lib/session'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

/** "Living room isn’t answering": the one wording for a server that doesn't answer (web `downText`). */
const downText = (name: string) => `${name || 'This server'} isn’t answering`

/**
 * web pages/settings/servers.tsx: every server on this TV, its sign-in, turning it off, signing out of
 * it, removing it, adding another, and linking another device. Left out: the servers found nearby
 * (Add a server's page finds them) and "Your data" (the TV doesn't copy the person's data between servers).
 */
export default function Screen() {
  const { all, inUse, signOutOf, remove, setEnabled, canTurnOff, signInAgain } = useServers()
  const said = downMessages.use()
  const [removing, setRemoving] = useState<ServerEntry | null>(null)
  const [linking, setLinking] = useState(false)
  useEffect(() => void loadDownMessages(), [])

  // Signed in, but `/me` didn't answer: the server is down.
  const isDown = (server: ServerEntry) => !server.disabled && !!server.token && !server.user
  const status = (server: ServerEntry): { text: string; color: string } =>
    server.disabled
      ? { text: 'Turned off: nothing from it shows until you turn it on', color: colors.muted }
      : isDown(server)
        ? { text: `${downText(server.name)}.`, color: colors.muted }
        : server.user
          ? { text: `Signed in as ${server.user.display_name}`, color: colors.success }
          : { text: 'Signed out', color: colors.muted }

  return (
    <SettingsLayout title="Servers" description="The Lithium servers this device uses. Each one has its own sign-in, and keeps a copy of your data: settings, what you watched, Favorites, Later and playlists.">
      <View style={{ gap: space[2] }}>
        {all.map((server, n) => {
          const s = status(server)
          // The last server in use stays on: the app would have nothing to show.
          const locked = !server.disabled && !canTurnOff(server.key)
          return (
            <ListRow key={server.key}>
              <View style={{ flex: 1, minWidth: px(256) }}>
                <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{server.name || 'Unnamed server'}</Text>
                <Muted>{server.url}</Muted>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1.5] }}>
                  {isDown(server) && <Unplug size={px(14)} color={colors.muted} />}
                  <Text style={[type.bodySm, { color: s.color }]}>{s.text}</Text>
                </View>
                {isDown(server) && said[server.key] ? (
                  <View style={{ marginTop: space[2], alignSelf: 'flex-start', borderRadius: radius.lg, borderWidth: 1, borderColor: withAlpha(colors.warning, 0.6), backgroundColor: withAlpha(colors.warning, 0.1), paddingHorizontal: space[3], paddingVertical: space[2] }}>
                    <Text style={[type.bodySm, { color: colors.foreground }]}>{said[server.key]}</Text>
                  </View>
                ) : null}
              </View>
              <Focusable
                accessibilityRole="switch"
                accessibilityLabel={`Use ${server.name || 'this server'}`}
                accessibilityState={{ checked: !server.disabled, disabled: locked }}
                disabled={locked}
                hasTVPreferredFocus={n === 0}
                onPress={() => setEnabled(server.key, !!server.disabled)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[2], paddingVertical: space[1.5], opacity: locked ? 0.5 : 1 }}
              >
                <Switch on={!server.disabled} />
                <Text style={[type.bodySm, { color: colors.foreground }]}>Use this server</Text>
              </Focusable>
              {server.disabled ? null : server.token ? (
                <Button ghost small label="Sign out of this server" onPress={() => void signOutOf(server.key)} />
              ) : (
                <Button
                  small
                  label="Sign in again"
                  onPress={() => {
                    signInAgain(server.key)
                    router.push('/sign-in')
                  }}
                />
              )}
              <ToneButton tone="danger" small label="Remove from this device" onPress={() => setRemoving(server)} />
            </ListRow>
          )
        })}
      </View>
      <View style={{ marginTop: space[6], flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
        <Button label="Add a server" icon={<Plus size={px(16)} color={colors.foreground} />} onPress={() => router.push('/connect')} />
        {inUse.some((s) => s.user) && <Button label="Link a device" icon={<Smartphone size={px(16)} color={colors.foreground} />} onPress={() => setLinking(true)} />}
      </View>
      <LinkDeviceDialog open={linking} onClose={() => setLinking(false)} />
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name || 'this server'} from this device?`}
        description="Its libraries no longer show here. Nothing changes on the server; you can add it again with its address."
      >
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
          <Button label="Keep it" autoFocus onPress={() => setRemoving(null)} />
          <ToneButton
            tone="destructive"
            label="Remove"
            onPress={() => {
              const server = removing
              setRemoving(null)
              if (server) void remove(server.key)
            }}
          />
        </View>
      </Dialog>
    </SettingsLayout>
  )
}
