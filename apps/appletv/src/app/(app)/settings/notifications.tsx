import type { Schemas } from '@lithium/api-client'
import { NOTIFICATIONS, notificationGroups, notificationLabel, unwrap } from '@lithium/core'
import { Bell, Filter } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { NewTitleFilters, useGenres } from '@/components/settings/NewTitleFilters'
import { CardGrid, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { useLibraries } from '@/lib/libraries'
import { chosenParts, filtersToSend } from '@/lib/newTitles'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, space, type } from '@/theme'

/**
 * web pages/settings/notifications.tsx in TV mode, for the person only: no admins' notifications on
 * a TV. "Where they go" is left out (a channel needs a bot token or an address typed and tested);
 * channels made on another device still get what is turned on here.
 */
export default function Screen() {
  const { api } = useSession()
  const libraries = useLibraries()
  const genres = useGenres(libraries)
  const [settings, setSettings] = useState<Schemas['NotificationSettings'] | null>(null)
  useEffect(() => void unwrap(api.GET('/api/v1/me/notifications')).then(setSettings, (e: Error) => notice.set(e.message)), [api])

  async function choose(body: Schemas['NotificationChoice']) {
    try {
      setSettings(await unwrap(api.PUT('/api/v1/me/notifications', { body })))
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  if (!settings) return <SettingsLayout title="Notifications" description="" />
  // Every kind's state goes back as it is: the admins' too, though the TV doesn't list them.
  const kinds = Object.fromEntries(settings.kinds.map((k) => [k.key, k.enabled]))
  const { everyone } = notificationGroups(settings.kinds, false)
  return (
    <SettingsLayout title="Notifications" description="What Lithium tells you, and where: on this device, Telegram, Discord, Slack, email, ntfy or a webhook." cards>
      <CardGrid>
        <SettingsCard icon={Bell} title="What you get" scope="everywhere" status={settings.on ? `${everyone.filter((k) => k.enabled).length} of ${everyone.length} on` : 'All off'} defaultOpen>
          <SwitchRow title="Notifications" hint="Turn them all off here, without losing your choices." on={settings.on} onChange={(on) => void choose({ on, kinds })} autoFocus />
          <View style={{ marginTop: space[6], gap: space[3], opacity: settings.on ? 1 : 0.5 }} accessibilityLabel="For you">
            <Text style={[type.bodySm, { marginBottom: space[3], fontWeight: '500', color: colors.muted }]}>For you</Text>
            {everyone.map((kind) => (
              <SwitchRow key={kind.key} title={notificationLabel(kind.key)} hint={NOTIFICATIONS[kind.key]?.hint} on={kind.enabled} disabled={!settings.on} onChange={(on) => void choose({ on: settings.on, kinds: { ...kinds, [kind.key]: on } })} />
            ))}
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
      </CardGrid>
    </SettingsLayout>
  )
}
