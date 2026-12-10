import { router } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { ListRow, Muted, SettingsLayout } from '@/components/settings/Settings'
import { Switch } from '@/components/Switch'
import { Button, Dialog } from '@/components/ui'
import type { ServerEntry } from '@/lib/servers'
import { useServers } from '@/lib/session'
import { colors, px, space, type } from '@/theme'

/**
 * web pages/settings/servers.tsx: every server on this TV, its sign-in, turning it off, signing out of
 * it, removing it, and adding another. Left out: Link a device, and the servers found nearby.
 */
export default function Screen() {
  const { all, signOutOf, remove, setEnabled, canTurnOff, signInAgain } = useServers()
  const [removing, setRemoving] = useState<ServerEntry | null>(null)

  const status = (server: ServerEntry): { text: string; color: string } =>
    server.disabled
      ? { text: 'Turned off: nothing from it shows until you turn it on', color: colors.muted }
      : server.user
        ? { text: `Signed in as ${server.user.display_name}`, color: colors.success }
        : server.token
          ? { text: 'Signed in; not answering right now', color: colors.muted }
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
                <Text style={[type.bodySm, { color: s.color }]}>{s.text}</Text>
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
              <Button ghost small label="Remove from this device" onPress={() => setRemoving(server)} />
            </ListRow>
          )
        })}
      </View>
      <View style={{ marginTop: space[6], flexDirection: 'row' }}>
        <Button label="Add a server" icon={<Plus size={px(16)} color={colors.foreground} />} onPress={() => router.push('/connect')} />
      </View>
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name || 'this server'} from this device?`}
        description="Its libraries no longer show here. Nothing changes on the server; you can add it again with its address."
      >
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
          <Button label="Keep it" autoFocus onPress={() => setRemoving(null)} />
          <Button
            label="Remove"
            primary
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
