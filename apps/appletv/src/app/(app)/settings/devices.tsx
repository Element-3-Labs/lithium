import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { Bot, Cast, MonitorSmartphone } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { CardGrid, ListRow, Muted, perServer, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { SaveButton } from '@/components/SaveButton'
import { Button, Field } from '@/components/ui'
import { useSaving } from '@/lib/useSaving'
import { agentControl, setAgentControl } from '@/lib/agentControl'
import { receiverSettings, setReceiverSettings } from '@/lib/cast'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, space, type } from '@/theme'

/** web pages/settings/devices.tsx, of the server chosen in "Settings for". Left out: the desktop's updates and voice key. */
export default perServer(Screen)

function Screen() {
  const { api } = useSession()
  const [devices, setDevices] = useState<Schemas['Device'][]>([])
  const receiver = receiverSettings.use()
  const agents = agentControl.use()
  const [name, setName] = useState(receiver.name)
  const current = devices.find((d) => d.current)
  const [deviceName, setDeviceName] = useState<string | null>(null)
  const saving = useSaving()
  const screenSaving = useSaving()
  const load = useCallback(async () => setDevices(await unwrap(api.GET('/api/v1/me/devices'))), [api])
  useEffect(() => void load().catch((e: Error) => notice.set(e.message)), [load])

  const act = (run: () => Promise<unknown>) => void run().then(load).catch((e: Error) => notice.set(e.message))
  async function rename() {
    const next = deviceName?.trim()
    if (!next) return
    try {
      await saving.track(unwrap(api.PATCH('/api/v1/me/device', { body: { name: next } })))
      await load()
      setDeviceName(null)
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  return (
    <SettingsLayout title="Your devices" description="Where you’re signed in, and what this device lets others do." cards>
      <CardGrid>
        <SettingsCard icon={MonitorSmartphone} title="Signed in" scope="account" status={`${devices.length} ${devices.length === 1 ? 'device' : 'devices'}`} description="Sign out anything you don’t recognize. Devices unused for 90 days are signed out on their own." defaultOpen autoFocus>
          {current && (
            <View style={{ marginBottom: space[4], gap: space[2] }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
                <Field label="This device’s name" value={deviceName ?? current.name} maxLength={100} onChangeText={setDeviceName} autoCapitalize="words" />
                <SaveButton state={saving.state} disabled={!deviceName?.trim() || deviceName.trim() === current.name} onPress={() => void rename()} />
              </View>
              <Muted>How your other apps and this list show it, like “Office Mac” or “Living room TV”.</Muted>
            </View>
          )}
          <View style={{ gap: space[2] }}>
            {devices.map((device) => (
              <ListRow key={device.id}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
                    {device.name} {device.current && <Text style={{ color: colors.muted }}>(this one)</Text>}
                  </Text>
                  <Muted>Last used {timeAgo(device.last_used_at)}</Muted>
                </View>
                {!device.current && <Button ghost label="Sign out" onPress={() => act(() => unwrap(api.DELETE('/api/v1/me/devices/{id}', { params: { path: { id: device.id } } })))} />}
              </ListRow>
            ))}
          </View>
          {devices.length > 1 && <Button label="Sign out all other devices" onPress={() => act(() => unwrap(api.DELETE('/api/v1/me/devices')))} />}
        </SettingsCard>

        <SettingsCard icon={Cast} title="Casting to this screen" scope="device" status={receiver.allow ? 'Allowed' : 'Off'} description="People at home can play titles here from their phone or computer, and control them from there.">
          <SwitchRow title="Allow casting to this screen" on={receiver.allow} onChange={(allow) => setReceiverSettings({ ...receiver, allow })} />
          {receiver.allow && (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
              <Field label="Screen name" value={name} maxLength={100} placeholder={current?.name ?? 'This device'} onChangeText={setName} autoCapitalize="words" />
              <SaveButton state={screenSaving.state} disabled={name.trim() === receiver.name} onPress={() => void screenSaving.track(Promise.resolve(setReceiverSettings({ ...receiver, name: name.trim() })))} />
            </View>
          )}
        </SettingsCard>

        <SettingsCard icon={Bot} title="Agents" scope="device" status={agents.allow ? 'Allowed' : 'Off'} description="AI agents with one of your API tokens can see what this app shows, open pages and play things. A note appears while they do.">
          <SwitchRow title="Let agents control this app" on={agents.allow} onChange={setAgentControl} />
        </SettingsCard>
      </CardGrid>
    </SettingsLayout>
  )
}
