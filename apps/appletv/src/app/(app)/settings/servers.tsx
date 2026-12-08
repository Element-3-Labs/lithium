import { router } from 'expo-router'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { ListRow, Muted, SettingsLayout } from '@/components/settings/Settings'
import { Switch } from '@/components/Switch'
import { Button, Dialog } from '@/components/ui'
import { useSession } from '@/lib/session'
import { colors, space, type } from '@/theme'

/**
 * web pages/settings/servers.tsx for the one server this TV knows. Left out: Add a server and Link a
 * device (the TV holds one server: Remove from this device, then connect to another), and the
 * servers found nearby (the connect page lists them).
 */
export default function Screen() {
  const { server, serverName, user, signOut, forgetServer } = useSession()
  const [removing, setRemoving] = useState(false)
  const name = serverName || 'Unnamed server'
  return (
    <SettingsLayout title="Servers" description="The Lithium servers this device uses. Each one has its own sign-in, and keeps a copy of your data: settings, what you watched, Favorites, Later and playlists.">
      <ListRow>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{name}</Text>
          <Muted>{server ?? ''}</Muted>
          <Text style={[type.bodySm, { color: user ? colors.success : colors.muted }]}>{user ? `Signed in as ${user.display_name}` : 'Signed out'}</Text>
        </View>
        {/* The last server in use stays on, as on the web: the app would have nothing to show. */}
        <View accessible accessibilityLabel={`Use ${serverName || 'this server'}`} accessibilityState={{ checked: true, disabled: true }} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], opacity: 0.5 }}>
          <Switch on />
          <Text style={[type.bodySm, { color: colors.foreground }]}>On</Text>
        </View>
        <Button
          ghost
          small
          autoFocus
          label="Sign out of this server"
          onPress={async () => {
            await signOut()
            router.replace('/sign-in')
          }}
        />
        <Button ghost small label="Remove from this device" onPress={() => setRemoving(true)} />
      </ListRow>
      <Dialog open={removing} onClose={() => setRemoving(false)} title={`Remove ${serverName || 'this server'} from this device?`} description="Its libraries no longer show here. Nothing changes on the server; you can add it again with its address.">
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
          <Button label="Keep it" autoFocus onPress={() => setRemoving(false)} />
          <Button
            label="Remove"
            primary
            onPress={async () => {
              setRemoving(false)
              await forgetServer()
              router.replace('/connect')
            }}
          />
        </View>
      </Dialog>
    </SettingsLayout>
  )
}
