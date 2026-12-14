import { Airplay, Cast, Globe, Monitor, Speaker, Tv } from 'lucide-react'
import { type ComponentType, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type CastItem, type CastOptions, type CastQueue, castTo, type Receiver, receivers } from '@/lib/cast'
import { createStore } from '@/lib/store'
import {
  airPlaySupported,
  castToGoogle,
  castToNative,
  googleCastSupported,
  lanAddress,
  loadGoogleCast,
  nativeCast,
  type PreparedCast,
  prepareRoutedCast,
  remotePlaybackSupported,
  watchAirPlay,
  watchGoogleCast,
  watchNativeCast,
} from '@/lib/castDevices'

/** "Play on…" asked from the command palette: the title page's picker or the player's. */
export const castPickerOpen = createStore<'page' | 'player' | null>(null)

const KIND_ICONS = { tv: Tv, desktop: Monitor, browser: Globe, dlna: Tv, speaker: Speaker }
const KIND_LABELS = { tv: 'TV', desktop: 'Desktop app', browser: 'Web browser', dlna: 'Smart TV (DLNA)', speaker: 'Speaker' }

/** Who can play it: speakers play music only, and a queue goes to the server's renderers (speakers, DLNA TVs) only. */
const plays = (receiver: Receiver, item: CastItem, queue?: CastQueue) => (queue ? receiver.kind === 'dlna' || receiver.kind === 'speaker' : receiver.kind !== 'speaker' || item.kind === 'track')

type Device = 'airplay' | 'googlecast' | 'remote'

/** The devices this platform casts to natively, as they come and go (only when the server is on the LAN). */
function useDevices(server: string, enabled: boolean): Device[] {
  const [lan, setLan] = useState(false)
  const [airplay, setAirplay] = useState(false)
  const [google, setGoogle] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void lanAddress(server).then(
      (url) => live && setLan(!!url),
      () => {},
    )
    return () => {
      live = false
    }
  }, [server, enabled])
  useEffect(() => {
    if (!lan) return
    const stops: (() => void)[] = []
    if (airPlaySupported()) stops.push(watchAirPlay(setAirplay))
    if (nativeCast) stops.push(watchNativeCast(setGoogle))
    else if (googleCastSupported()) {
      let live = true
      void loadGoogleCast().then((ok) => live && ok && stops.push(watchGoogleCast(setGoogle)))
      stops.push(() => (live = false))
    }
    return () => stops.forEach((stop) => stop())
  }, [lan])
  if (!lan) return []
  return [...(airplay ? (['airplay'] as const) : []), ...(google ? (['googlecast'] as const) : []), ...(!google && remotePlaybackSupported() ? (['remote'] as const) : [])]
}

const DEVICE: Record<Device, { name: string; label: string; icon: ComponentType<{ className?: string }> }> = {
  airplay: { name: 'AirPlay', label: 'Apple TV, Mac or AirPlay speaker', icon: Airplay },
  googlecast: { name: 'Chromecast', label: 'Google Cast', icon: Cast },
  remote: { name: 'Cast', label: 'A nearby device', icon: Cast },
}

/**
 * "Play on…": shown when the household has another Lithium screen accepting casts, or this
 * platform sees an AirPlay or Cast device. Picking one plays `item` there, from what `options()`
 * says (read when picked), and this device becomes the remote. Devices need the file (`fileId`).
 * Music from the queue (`queue`) goes to speakers and DLNA TVs, which play the whole queue.
 */
export default function CastButton({ server, item, fileId, options, queue, onCast, compact, pickerKey, buttonless }: { server: string; item: CastItem; fileId?: number; options: () => CastOptions; queue?: CastQueue; onCast?: () => void; compact?: boolean; pickerKey?: 'page' | 'player'; /** Only the picker, opened through `castPickerOpen` (a menu's "Play on…"). */ buttonless?: boolean }) {
  const [screens, setScreens] = useState<Receiver[]>([])
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState<string | null>(null)
  /** AirPlay and Remote Playback: the media is ready, the system picker opens on the next press. */
  const [prepared, setPrepared] = useState<{ device: Device; cast: PreparedCast } | null>(null)
  const preparedRef = useRef(prepared)
  preparedRef.current = prepared
  const devices = useDevices(server, fileId != null)
  const refresh = () =>
    receivers(server).then(
      (list) => setScreens(list.filter((r) => !r.this_device && plays(r, item, queue))),
      () => setScreens([]),
    )
  useEffect(() => {
    void refresh()
  }, [server])

  // The command palette's "Play on…" for this button.
  const wanted = castPickerOpen.use()
  useEffect(() => {
    if (!pickerKey || wanted !== pickerKey) return
    castPickerOpen.set(null)
    if (!screens.length && !devices.length) return void toast('No other screen to play on right now.')
    void refresh()
    setOpen(true)
  }, [wanted])

  if (!screens.length && !devices.length) return null

  function close(next: boolean) {
    setOpen(next)
    if (!next) setPrepared(null)
  }

  async function run(key: string, name: string, cast: () => Promise<void>) {
    if (sending) return
    setSending(key)
    try {
      await cast()
      close(false)
      onCast?.()
    } catch (e) {
      const message = (e as Error).message
      if (message !== 'cancel' && message !== 'cancelled') toast.error(`Couldn’t play on ${name}: ${message}`)
      void refresh()
    } finally {
      setSending(null)
    }
  }

  function pickDevice(device: Device) {
    if (fileId == null) return
    const chosen = options()
    if (device === 'googlecast') {
      // Google's picker needs this very press: no awaiting before it.
      void run(device, DEVICE.googlecast.name, () => (nativeCast ? castToNative : castToGoogle)(server, item, fileId, chosen))
      return
    }
    if (sending) return
    setSending(device)
    prepareRoutedCast(device, server, item, fileId, chosen).then(
      (cast) => setPrepared({ device, cast }),
      (e: Error) => toast.error(`Couldn’t prepare ${DEVICE[device].name}: ${e.message}`),
    ).finally(() => setSending(null))
  }

  const opener = () => {
    void refresh()
    setOpen(true)
  }

  return (
    <>
      {buttonless ? null : compact ? (
        <Button variant="ghost" size="icon-lg" aria-label="Play on another screen" onClick={opener}>
          <Cast className="size-5" />
        </Button>
      ) : (
        <Button size="lg" variant="secondary" onClick={opener}>
          <Cast /> Play on…
        </Button>
      )}
      <Dialog open={open} onOpenChange={close}>
        <DialogContent
          className="sm:max-w-md"
          onCloseAutoFocus={() => {
            // A prepared AirPlay cast that was never sent: let it go.
            if (!preparedRef.current) return
            preparedRef.current.cast.cancel()
          }}
        >
          <DialogHeader>
            <DialogTitle>Play on…</DialogTitle>
            <DialogDescription>{item.title} plays there, and you control it from here.</DialogDescription>
          </DialogHeader>
          {prepared ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">Ready. Choose the device in the list that opens.</p>
              <Button
                autoFocus
                onClick={() => {
                  prepared.cast.choose()
                  setPrepared(null)
                  setOpen(false)
                  onCast?.()
                }}
              >
                <PreparedIcon device={prepared.device} /> Choose a {DEVICE[prepared.device].name} device
              </Button>
            </div>
          ) : (
            <ul className="flex flex-col gap-1">
              {screens.map((receiver) => {
                const Icon = KIND_ICONS[receiver.kind]
                const playingIt = receiver.playing?.item_id === item.id
                const key = `screen-${receiver.id}`
                return (
                  <li key={key}>
                    <Row icon={Icon} name={receiver.name} label={sending === key ? 'Starting…' : playingIt ? 'Playing this now' : KIND_LABELS[receiver.kind]} busy={sending === key} onClick={() => void run(key, receiver.name, () => castTo(server, receiver, item, options(), queue))} />
                  </li>
                )
              })}
              {devices.map((device) => (
                <li key={device}>
                  <Row icon={DEVICE[device].icon} name={DEVICE[device].name} label={sending === device ? 'Starting…' : DEVICE[device].label} busy={sending === device} onClick={() => pickDevice(device)} />
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function PreparedIcon({ device }: { device: Device }) {
  const Icon = DEVICE[device].icon
  return <Icon />
}

/** One target; stays focusable while busy (a TV remote keeps its place), repeat presses are ignored. */
function Row({ icon: Icon, name, label, busy, onClick }: { icon: ComponentType<{ className?: string }>; name: string; label: string; busy: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" className="h-auto w-full justify-start gap-4 px-4 py-3 text-left" aria-busy={busy} onClick={onClick}>
      <Icon className="size-6 flex-none" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block text-sm text-muted-foreground">{label}</span>
      </span>
    </Button>
  )
}
