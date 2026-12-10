import type { Schemas } from '@lithium/api-client'
import { CHANNEL_KINDS, NOTIFICATIONS, newChannel, notificationGroups, notificationLabel, unwrap } from '@lithium/core'
import { Bell, Filter, Send } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { AddChannel, ChannelCard } from '@/components/settings/Channels'
import { NewTitleFilters, useGenres } from '@/components/settings/NewTitleFilters'
import { CardGrid, Muted, perServer, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { Button } from '@/components/ui'
import { useLibraries } from '@/lib/libraries'
import { chosenParts, filtersToSend } from '@/lib/newTitles'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, space, type } from '@/theme'

/** A TV shows no system notifications: every kind of channel but "This device". */
const KINDS = CHANNEL_KINDS.filter((k) => k.kind !== 'device')

/**
 * web pages/settings/notifications.tsx in TV mode, of the server chosen in "Settings for". Channel
 * fields are typed with the tvOS keyboard, Siri, or an iPhone's keyboard (which can paste a token).
 */
export default perServer(Screen)

function Screen() {
  const { api, user } = useSession()
  const isAdmin = user?.role === 'owner' || user?.role === 'admin'
  const libraries = useLibraries()
  const genres = useGenres(libraries)
  const [settings, setSettings] = useState<Schemas['NotificationSettings'] | null>(null)
  const [channels, setChannels] = useState<Schemas['Channel'][]>([])
  const [adding, setAdding] = useState(false)
  const loadChannels = useCallback(async () => setChannels(await unwrap(api.GET('/api/v1/me/channels'))), [api])
  useEffect(() => void unwrap(api.GET('/api/v1/me/notifications')).then(setSettings, (e: Error) => notice.set(e.message)), [api])
  useEffect(() => void loadChannels().catch(() => {}), [loadChannels])

  async function choose(body: Schemas['NotificationChoice']) {
    try {
      setSettings(await unwrap(api.PUT('/api/v1/me/notifications', { body })))
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  if (!settings) return <SettingsLayout title="Notifications" description="" />
  const kinds = Object.fromEntries(settings.kinds.map((k) => [k.key, k.enabled]))
  const { everyone, admins } = notificationGroups(settings.kinds, isAdmin)
  const shown = [...everyone, ...admins]
  const kindList = (title: string, list: Schemas['NotificationKind'][]) => (
    <View style={{ marginTop: space[6], gap: space[3] }} accessibilityLabel={title}>
      <Text style={[type.bodySm, { marginBottom: space[3], fontWeight: '500', color: colors.muted }]}>{title}</Text>
      {list.map((kind) => (
        <SwitchRow key={kind.key} title={notificationLabel(kind.key)} hint={NOTIFICATIONS[kind.key]?.hint} on={kind.enabled} disabled={!settings.on} onChange={(on) => void choose({ on: settings.on, kinds: { ...kinds, [kind.key]: on } })} />
      ))}
    </View>
  )
  return (
    <SettingsLayout title="Notifications" description="What Lithium tells you, and where: on this device, Telegram, Discord, Slack, WhatsApp, email, ntfy or a webhook." cards>
      <CardGrid>
        <SettingsCard icon={Bell} title="What you get" scope="everywhere" status={settings.on ? `${shown.filter((k) => k.enabled).length} of ${shown.length} on` : 'All off'} defaultOpen>
          <SwitchRow title="Notifications" hint="Turn them all off here, without losing your choices." on={settings.on} onChange={(on) => void choose({ on, kinds })} autoFocus />
          <View style={{ opacity: settings.on ? 1 : 0.5 }}>
            {kindList('For you', everyone)}
            {admins.length > 0 && kindList('For admins', admins)}
          </View>
        </SettingsCard>

        <SettingsCard
          icon={Filter}
          title="New titles"
          scope="account"
          status={chosenParts(settings.filters) ? 'Your choice' : 'Everything new'}
          description="What “New in libraries” and “New episode” tell you about. Each channel follows this unless you choose otherwise for it."
        >
          {/* A server from before these filters sends none: everything new, as there. */}
          <NewTitleFilters filters={settings.filters ?? {}} libraries={libraries} genres={genres} disabled={!settings.on} onChange={(filters) => void choose({ on: settings.on, kinds, filters: filtersToSend(filters) })} />
        </SettingsCard>

        <SettingsCard
          icon={Send}
          title="Where they go"
          scope="account"
          status={channels.length ? `${channels.length} ${channels.length === 1 ? 'channel' : 'channels'}` : 'No channel yet'}
          warning={channels.some((c) => c.last_error)}
          description="Each channel gets the notifications turned on above, unless you choose otherwise for it."
          defaultOpen
        >
          {channels.length === 0 ? (
            <Muted>No channel yet: nothing reaches you.</Muted>
          ) : (
            <View style={{ gap: space[2] }}>
              {channels.map((channel) => (
                <ChannelCard key={channel.id} channel={channel} kinds={shown} newTitles={{ libraries, genres, person: settings.filters ?? {} }} onChange={loadChannels} />
              ))}
            </View>
          )}
          <Button label="Add a channel" onPress={() => setAdding(true)} />
        </SettingsCard>
      </CardGrid>

      <AddChannel
        open={adding}
        kinds={KINDS}
        unready={{
          email: settings.email_ready ? undefined : 'An admin sets up the server’s email first.',
          whatsapp: settings.whatsapp_ready ? undefined : 'The server’s admin links a WhatsApp number first.',
        }}
        onClose={() => setAdding(false)}
        onAdd={async (kind, form) => {
          await unwrap(api.POST('/api/v1/me/channels', { body: newChannel(kind, form) }))
          setAdding(false)
          await loadChannels()
        }}
      />
    </SettingsLayout>
  )
}
