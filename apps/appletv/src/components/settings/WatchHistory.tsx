import type { Schemas } from '@lithium/api-client'
import { ApiError, TRACKER_LABEL, type TrackerKind, trackerStatus, unwrap } from '@lithium/core'
import { Clapperboard } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { Button, Field } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Alert, Muted, SettingsCard, SwitchRow } from './Settings'

type Trackers = Schemas['Trackers']
type Linked = Schemas['Tracker']

const KINDS: TrackerKind[] = ['trakt', 'simkl', 'letterboxd']

/**
 * The person's watch histories (web components/settings/WatchHistory.tsx). Trakt and Simkl link with
 * a code entered on a phone, from its QR code. Letterboxd files are imported and exported on a computer.
 */
export function WatchHistory() {
  const { api } = useSession()
  const [trackers, setTrackers] = useState<Trackers | null>(null)
  const [missing, setMissing] = useState(false)
  const load = async () => {
    try {
      setTrackers(await unwrap(api.GET('/api/v1/me/tracking')))
    } catch (e) {
      // A server from before watch histories doesn't know the route.
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else notice.set((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per server
  }, [api])
  // A first sync runs on the server once linked: look again until it's done.
  const syncing = trackers?.linked.some((l) => !l.synced_at && !l.last_error)
  useEffect(() => {
    if (!syncing) return
    const every = setInterval(() => void load(), 2000)
    return () => clearInterval(every)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- while syncing
  }, [syncing])

  if (missing) return null
  const status = trackers?.linked.length ? trackers.linked.map((l) => TRACKER_LABEL[l.kind as TrackerKind]).join(', ') : 'Not linked'
  return (
    <SettingsCard icon={Clapperboard} title="Linked services" scope="account" status={status} defaultOpen autoFocus>
      <Muted>What you finish watching here goes to Trakt and Simkl, with your ratings and Later. What you watched, rated or listed there comes here, for the titles in your libraries. Letterboxd’s diary is read from your profile.</Muted>
      {trackers && (
        <View style={{ gap: space[4] }}>
          {KINDS.map((kind) => (
            <Service
              key={kind}
              kind={kind}
              linked={trackers.linked.find((l) => l.kind === kind)}
              available={kind === 'trakt' ? trackers.trakt_available : kind === 'simkl' ? trackers.simkl_available : true}
              onChange={setTrackers}
            />
          ))}
        </View>
      )}
      <Muted>Import your Letterboxd data, or export what you watched for Letterboxd, from Lithium on a computer: Settings, Watch history.</Muted>
    </SettingsCard>
  )
}

function Service({ kind, linked, available, onChange }: { kind: TrackerKind; linked: Linked | undefined; available: boolean; onChange: (t: Trackers) => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const label = TRACKER_LABEL[kind]
  const path = { params: { path: { kind } } }
  const [busy, setBusy] = useState(false)
  const run = async (call: () => Promise<Trackers | null>, done?: string) => {
    setBusy(true)
    try {
      const next = await call()
      if (next) onChange(next)
      if (done) notice.set(done)
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <View accessibilityLabel={label} style={{ gap: space[3], borderRadius: radius.lg, backgroundColor: theme.background, padding: space[5] }}>
      {linked ? (
        <SwitchRow title={label} on={linked.enabled} onChange={(enabled) => void run(() => unwrap(api.PATCH('/api/v1/me/tracking/{kind}', { ...path, body: { enabled } })))} />
      ) : (
        <Text accessibilityRole="header" style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
          {label}
        </Text>
      )}
      {linked ? (
        <>
          <Text style={[type.bodySm, { color: colors.muted }]}>
            Linked as <Text style={{ fontWeight: '500', color: colors.foreground }}>{linked.name}</Text> · {linked.enabled ? trackerStatus(linked) : 'Off'}
          </Text>
          <Alert>{linked.last_error}</Alert>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
            <Button label={busy ? 'Syncing…' : 'Sync now'} disabled={busy || !linked.enabled} onPress={() => void run(() => unwrap(api.POST('/api/v1/me/tracking/{kind}/sync', path)))} />
            <Button
              ghost
              label="Unlink"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await unwrap(api.DELETE('/api/v1/me/tracking/{kind}', path))
                  return unwrap(api.GET('/api/v1/me/tracking'))
                }, `${label} unlinked`)
              }
            />
          </View>
        </>
      ) : kind === 'letterboxd' ? (
        <LetterboxdLink onLinked={(t) => void run(async () => t, 'Letterboxd linked')} />
      ) : available ? (
        <DeviceLink kind={kind} onLinked={(t) => void run(async () => t, `${label} linked`)} />
      ) : (
        <Muted>{label} needs an app key on this server: an admin can add one in the server’s settings, under Posters and info.</Muted>
      )}
    </View>
  )
}

function DeviceLink({ kind, onLinked }: { kind: TrackerKind; onLinked: (t: Trackers) => void }) {
  const { api } = useSession()
  const label = TRACKER_LABEL[kind]
  const [device, setDevice] = useState<Schemas['DeviceCode'] | null>(null)
  useEffect(() => {
    if (!device) return
    const started = Date.now()
    // Simkl links with the code shown, Trakt with its device code.
    const code = kind === 'simkl' ? device.user_code : device.device_code
    const every = setInterval(
      () => {
        if (Date.now() - started > device.expires_in * 1000) return setDevice(null)
        void unwrap(api.PUT('/api/v1/me/tracking/{kind}', { params: { path: { kind } }, body: { code } })).then(
          (linked) => {
            setDevice(null)
            onLinked(linked)
          },
          (e: Error) => {
            if (e instanceof ApiError && e.status === 409) return
            setDevice(null)
            notice.set(e.message)
          },
        )
      },
      Math.max(device.interval, 2) * 1000,
    )
    return () => clearInterval(every)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per code
  }, [device?.device_code])

  async function connect() {
    try {
      setDevice(await unwrap(api.POST('/api/v1/me/tracking/{kind}/device', { params: { path: { kind } } })))
    } catch (e) {
      notice.set((e as Error).message)
    }
  }
  return device ? (
    <View style={{ gap: space[3], alignItems: 'flex-start' }}>
      <Text style={[type.bodySm, { color: colors.foreground }]}>Scan this with your phone, or go to {device.url.replace(/^https?:\/\//, '')}, and enter this code:</Text>
      <Text accessibilityLabel={`Code ${device.user_code.split('').join(' ')}`} style={{ fontSize: px(40), letterSpacing: px(6), fontWeight: '600', color: colors.foreground }}>
        {device.user_code}
      </Text>
      <QrLink url={device.url} label={`Open ${label}`} size={px(128)} />
      <Text accessibilityLiveRegion="polite" style={[type.bodySm, { color: colors.muted }]}>
        Waiting for {label}…
      </Text>
      <Button ghost label="Cancel" onPress={() => setDevice(null)} />
    </View>
  ) : (
    <Button primary label={`Connect ${label}`} onPress={() => void connect()} />
  )
}

function LetterboxdLink({ onLinked }: { onLinked: (t: Trackers) => void }) {
  const { api } = useSession()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      onLinked(await unwrap(api.PUT('/api/v1/me/tracking/{kind}', { params: { path: { kind: 'letterboxd' } }, body: { code: name.trim() } })))
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: space[3], alignItems: 'flex-start' }}>
      <Field label="Letterboxd username" value={name} onChangeText={setName} autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => name.trim() && void submit()} />
      <Button primary label="Link" disabled={busy || !name.trim()} onPress={() => void submit()} />
      <Muted>Films you log in your diary there are marked watched here, with your rating.</Muted>
    </View>
  )
}
