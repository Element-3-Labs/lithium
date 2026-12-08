import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Cast, Globe, Monitor, Tv } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'
import { Button, Dialog, ErrorText } from './ui'

type Receiver = Schemas['Receiver']
const KIND_ICONS = { tv: Tv, desktop: Monitor, browser: Globe, dlna: Tv }
const KIND_LABELS = { tv: 'TV', desktop: 'Desktop app', browser: 'Web browser', dlna: 'Smart TV (DLNA)' }

/**
 * "Play on…" (web components/CastButton.tsx): shown when the household has another Lithium screen
 * accepting casts; picking one plays the title there, from where `start` says.
 * shortcut: the TV only sends it: the web's remote for what it cast (and AirPlay or Cast devices)
 * aren't here; the other screen is controlled from itself.
 */
export function PlayOn({ item, start }: { item: { id: number; title: string }; start: () => number }) {
  const { api } = useSession()
  const [screens, setScreens] = useState<Receiver[]>([])
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState<number | null>(null)
  const [error, setError] = useState('')
  const refresh = () => unwrap(api.GET('/api/v1/cast/receivers')).then((list) => setScreens(list.filter((r) => !r.this_device)), () => setScreens([]))
  useEffect(() => {
    void refresh()
  }, [api])
  if (!screens.length) return null

  async function play(receiver: Receiver) {
    if (sending !== null) return
    setSending(receiver.id)
    setError('')
    try {
      await unwrap(api.POST('/api/v1/cast/{receiver}/play', { params: { path: { receiver: receiver.id } }, body: { item_id: item.id, start: start() } }))
      setOpen(false)
    } catch (e) {
      setError(`Couldn’t play on ${receiver.name}: ${(e as Error).message}`)
      void refresh()
    } finally {
      setSending(null)
    }
  }

  return (
    <>
      <Button
        large
        label="Play on…"
        icon={<Cast size={px(16)} color={colors.foreground} />}
        onPress={() => {
          void refresh()
          setOpen(true)
        }}
      />
      <Dialog open={open} onClose={() => setOpen(false)} title="Play on…" description={`${item.title} plays there; control it from that screen.`}>
        <View style={{ gap: space[1] }}>
          {screens.map((receiver, i) => {
            const Icon = KIND_ICONS[receiver.kind]
            const label = sending === receiver.id ? 'Starting…' : receiver.playing?.item_id === item.id ? 'Playing this now' : KIND_LABELS[receiver.kind]
            return (
              <Focusable key={receiver.id} hasTVPreferredFocus={i === 0} accessibilityRole="button" accessibilityLabel={receiver.name} accessibilityState={{ busy: sending === receiver.id }} onPress={() => void play(receiver)} radius={radius.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], paddingHorizontal: space[4], paddingVertical: space[3] }}>
                <Icon size={px(24)} color={colors.foreground} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>
                    {receiver.name}
                  </Text>
                  <Text style={[type.bodySm, { color: colors.muted }]}>{label}</Text>
                </View>
              </Focusable>
            )
          })}
        </View>
        <ErrorText>{error}</ErrorText>
      </Dialog>
    </>
  )
}
