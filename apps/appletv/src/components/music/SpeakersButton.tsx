import { currentEntry, unwrap } from '@lithium/core'
import { Cast } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { KIND_ICONS, KIND_LABELS } from '@/components/PlayOn'
import { IconButton } from '@/components/player/Controls'
import { Dialog, ErrorText } from '@/components/ui'
import { castQueue, playsQueue, type Receiver } from '@/lib/cast'
import { queue, stop } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

/**
 * The music bar's "Play on…" (web CastButton with `queue`, in TV mode): shown when the household has a
 * speaker or a DLNA TV; picking one hands it the queue, at this song and where it is (`start()`), and the
 * music stops here. The cast bar is then its remote.
 */
export function SpeakersButton({ title, start }: { title: string; start: () => number }) {
  const { api, key } = useSession()
  const [speakers, setSpeakers] = useState<Receiver[]>([])
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState<number | null>(null)
  const [error, setError] = useState('')
  // The first speaker takes the focus once the dialog is up: asked at mount, Close (its first control) wins.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!open) return setShown(false)
    const timer = setTimeout(() => setShown(true), 300)
    return () => clearTimeout(timer)
  }, [open])
  const refresh = () => unwrap(api.GET('/api/v1/cast/receivers')).then((list) => setSpeakers(list.filter(playsQueue)), () => setSpeakers([]))
  useEffect(() => {
    void refresh()
  }, [api])
  if (!speakers.length) return null
  const playing = currentEntry(queue.get())?.item.id

  async function play(receiver: Receiver) {
    const state = queue.get()
    if (sending !== null || !state) return
    setSending(receiver.id)
    setError('')
    try {
      await castQueue(api, key, receiver, { entries: state.items, index: state.index }, start())
      setOpen(false)
      stop()
    } catch (e) {
      setError(`Couldn’t play on ${receiver.name}: ${(e as Error).message}`)
      void refresh()
    } finally {
      setSending(null)
    }
  }

  return (
    <>
      <IconButton
        label="Play on another screen"
        icon={Cast}
        onPress={() => {
          void refresh()
          setOpen(true)
        }}
      />
      <Dialog open={open} onClose={() => setOpen(false)} title="Play on…" description={`${title} plays there, and you control it from here.`}>
        <View style={{ gap: space[1] }}>
          {speakers.map((receiver, i) => {
            const Icon = KIND_ICONS[receiver.kind]
            return (
              <Focusable key={receiver.id} hasTVPreferredFocus={shown && i === 0} accessibilityRole="button" accessibilityLabel={receiver.name} accessibilityState={{ busy: sending === receiver.id }} onPress={() => void play(receiver)} radius={radius.md} style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], paddingHorizontal: space[4], paddingVertical: space[3] }}>
                <Icon size={px(24)} color={colors.foreground} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>
                    {receiver.name}
                  </Text>
                  <Text style={[type.bodySm, { color: colors.muted }]}>{sending === receiver.id ? 'Starting…' : receiver.playing?.item_id === playing ? 'Playing this now' : KIND_LABELS[receiver.kind]}</Text>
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
