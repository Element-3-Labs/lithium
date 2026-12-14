import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Cast, Globe, Monitor, Speaker, Tv } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'
import { IconButton } from './player/Controls'
import { Button, Dialog, ErrorText } from './ui'

type Receiver = Schemas['Receiver']
export const KIND_ICONS = { tv: Tv, desktop: Monitor, browser: Globe, dlna: Tv, speaker: Speaker }
export const KIND_LABELS = { tv: 'TV', desktop: 'Desktop app', browser: 'Web browser', dlna: 'Smart TV (DLNA)', speaker: 'Speaker' }

/**
 * "Play on…" (web components/CastButton.tsx): shown when the household has another Lithium screen
 * accepting casts; picking one plays the title there, from where `start` says.
 * shortcut: the TV only sends it: the web's remote for what it cast (and AirPlay or Cast devices)
 * aren't here; the other screen is controlled from itself. Speakers play music: the bar's Play on… (music/SpeakersButton.tsx).
 * Given `open`, it has no button of its own (a menu row opens it: web CastButton `buttonless`), and
 * `onScreens` says whether there is a screen to offer.
 */
export function PlayOn({ item, start, tracks, compact, onCast, open: opened, onClose, onScreens }: { item: { id: number; title: string }; start: () => number; tracks?: () => { audio_stream: number | null; subtitle_stream: number | null }; compact?: boolean; onCast?: () => void; open?: boolean; onClose?: () => void; onScreens?: (any: boolean) => void }) {
  const { api } = useSession()
  const [screens, setScreens] = useState<Receiver[]>([])
  const [shown, setOpen] = useState(false)
  const buttonless = opened !== undefined
  const open = buttonless ? opened : shown
  const close = () => (buttonless ? onClose?.() : setOpen(false))
  const [sending, setSending] = useState<number | null>(null)
  const [error, setError] = useState('')
  const refresh = () => unwrap(api.GET('/api/v1/cast/receivers')).then((list) => setScreens(list.filter((r) => !r.this_device && r.kind !== 'speaker')), () => setScreens([]))
  useEffect(() => {
    void refresh()
  }, [api, opened])
  useEffect(() => onScreens?.(screens.length > 0), [screens.length > 0])
  if (!screens.length) return null

  const opener = () => {
    void refresh()
    setOpen(true)
  }

  async function play(receiver: Receiver) {
    if (sending !== null) return
    setSending(receiver.id)
    setError('')
    try {
      await unwrap(api.POST('/api/v1/cast/{receiver}/play', { params: { path: { receiver: receiver.id } }, body: { item_id: item.id, start: start(), ...tracks?.() } }))
      close()
      onCast?.()
    } catch (e) {
      setError(`Couldn’t play on ${receiver.name}: ${(e as Error).message}`)
      void refresh()
    } finally {
      setSending(null)
    }
  }

  return (
    <>
      {buttonless ? null : compact ? (
        // The player's top bar (web CastButton `compact`): an icon, handing over where it plays; the player then closes.
        <IconButton label="Play on another screen" icon={Cast} onPress={opener} />
      ) : (
        <Button large label="Play on…" icon={<Cast size={px(16)} color={colors.foreground} />} onPress={opener} />
      )}
      <Dialog open={open} onClose={close} title="Play on…" description={`${item.title} plays there; control it from that screen.`}>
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
