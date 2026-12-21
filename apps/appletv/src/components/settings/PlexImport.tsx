import type { Schemas } from '@lithium/api-client'
import { ApiError, resultSummary, unwrap } from '@lithium/core'
import { MonitorPlay } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { Button } from '@/components/ui'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, space, type } from '@/theme'
import { Alert, Muted, SettingsCard, SwitchRow } from './Settings'

type MyPlex = Schemas['MyPlex']

/** What comes over, as it reads for one person's own account (web components/settings/PlexImport.tsx). */
const SWITCHES = [
  { key: 'watched', title: 'Watched, and where you stopped' },
  { key: 'history', title: 'Play history, with its dates (from your own server)' },
  { key: 'playlists', title: 'Your playlists' },
  { key: 'ratings', title: 'Your ratings' },
] as const

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.')

function status(plex: MyPlex | null | undefined): string {
  if (!plex) return 'Not connected'
  if (!plex.server_id) return 'Choose your Plex server'
  if (plex.syncing) return 'Importing now…'
  if (plex.last_error) return 'Last import failed'
  if (plex.last_sync_at) return resultSummary(plex.last_result)
  return 'Not imported yet'
}

/** Your own Plex: sign in with the code at plex.tv/link, pick a server (yours or shared with you) and what comes over, to your account only. */
export function PlexImport() {
  const { api } = useSession()
  const [plex, setPlex] = useState<MyPlex | null | undefined>(undefined)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = () =>
    unwrap(api.GET('/api/v1/me/plex')).then(setPlex, (e: Error) => {
      // A server from before this card doesn't know the route.
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else notice.set(e.message)
    })
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per server
  }, [api])
  // An import runs on the server: look again until it's done.
  useEffect(() => {
    if (!plex?.syncing) return
    const every = setInterval(() => void load(), 2000)
    return () => clearInterval(every)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- while importing
  }, [plex?.syncing])

  async function run(call: () => Promise<MyPlex | null | undefined>, done?: string) {
    setBusy(true)
    try {
      const next = await call()
      if (next !== undefined) setPlex(next)
      if (done) notice.set(done)
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const change = (body: Schemas['MyPlexChange']) => void run(() => unwrap(api.PATCH('/api/v1/me/plex', { body })))

  if (missing) return null
  return (
    <SettingsCard icon={MonitorPlay} title="Plex" scope="account" status={status(plex)} warning={!!plex?.last_error}>
      <Muted>Bring what you watched on Plex, with your ratings and playlists, to your account here. It comes over now and every hour after, until you disconnect. Nothing is written to Plex.</Muted>
      {plex === null && <SignIn onSignedIn={setPlex} />}
      {plex && (
        <View style={{ gap: space[4] }}>
          <Text style={[type.bodySm, { color: colors.muted }]}>
            Signed in to Plex as <Text style={{ fontWeight: '500', color: colors.foreground }}>{plex.account}</Text>
          </Text>
          <Servers plex={plex} busy={busy} onChoose={(server_id) => change({ server_id })} />
          {plex.server_id && (
            <>
              {SWITCHES.map(({ key, title }) => (
                <View key={key} style={{ gap: space[2] }}>
                  <SwitchRow title={title} on={plex[key]} disabled={busy} onChange={(on) => change({ [key]: on })} />
                  {key === 'playlists' && plex.playlists && <Playlists key={plex.server_id} chosen={plex.playlist_keys} onChoose={(playlist_keys) => change({ playlist_keys })} />}
                </View>
              ))}
              <Alert>{plex.last_error && sentence(plex.last_error)}</Alert>
              {plex.last_result?.notes?.map((note) => <Muted key={note}>{sentence(note)}</Muted>)}
              {!!plex.last_result?.unmatched.length && <Muted>Not in Lithium: {plex.last_result.unmatched.join(', ')}</Muted>}
            </>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
            {plex.server_id && <Button primary label={plex.syncing ? 'Importing…' : 'Import now'} disabled={busy || plex.syncing} onPress={() => void run(() => unwrap(api.POST('/api/v1/me/plex/sync')))} />}
            <Button
              ghost
              label="Disconnect"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await unwrap(api.DELETE('/api/v1/me/plex'))
                  return null
                }, 'Plex disconnected. What it brought stays.')
              }
            />
          </View>
        </View>
      )}
    </SettingsCard>
  )
}

/** The servers the Plex account opens, one button each; the chosen one is lit. */
function Servers({ plex, busy, onChoose }: { plex: MyPlex; busy: boolean; onChoose: (id: string) => void }) {
  const { api } = useSession()
  const [servers, setServers] = useState<Schemas['PlexServer'][] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void unwrap(api.GET('/api/v1/me/plex/servers')).then(setServers, (e: Error) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per account
  }, [plex.account])
  if (error) return <Alert>{sentence(error)}</Alert>
  if (!servers) return <Muted>Reading your Plex servers…</Muted>
  if (!servers.length) return <Muted>This Plex account opens no server.</Muted>
  return (
    <View style={{ gap: space[2] }}>
      <Text style={[type.bodySm, { color: colors.muted }]}>{plex.server_id ? 'Plex server' : 'Choose your Plex server'}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
        {servers.map((s) => (
          <Button key={s.id} primary={s.id === plex.server_id} label={s.owned ? s.name : `${s.name} (shared)`} disabled={busy} onPress={() => s.id !== plex.server_id && onChoose(s.id)} />
        ))}
      </View>
    </View>
  )
}

/** The playlists to copy: none until chosen. */
function Playlists({ chosen, onChoose }: { chosen: string[] | undefined; onChoose: (keys: string[]) => void }) {
  const { api } = useSession()
  const [choices, setChoices] = useState<Schemas['PlexPlaylist'][] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void unwrap(api.GET('/api/v1/me/plex/playlists')).then(setChoices, (e: Error) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per server (keyed)
  }, [])
  if (error) return <Alert>{sentence(error)}</Alert>
  if (!choices) return <Muted>Reading Plex’s playlists…</Muted>
  if (!choices.length) return <Muted>No playlist of yours on this Plex server.</Muted>
  const on = new Set(chosen ?? [])
  return (
    <View style={{ gap: space[1], paddingLeft: px(16) }}>
      {choices.map((c) => (
        <SwitchRow
          key={c.key}
          small
          title={`${c.title} · ${c.count}`}
          on={on.has(c.key)}
          onChange={(checked) => onChoose(choices.map((x) => x.key).filter((k) => (k === c.key ? checked : on.has(k))))}
        />
      ))}
    </View>
  )
}

/** Signing in: the code at plex.tv/link, from a phone by its QR code; Lithium finds out by itself. */
function SignIn({ onSignedIn }: { onSignedIn: (plex: MyPlex) => void }) {
  const { api } = useSession()
  const [pin, setPin] = useState<Schemas['PlexSignIn'] | null>(null)
  useEffect(() => {
    if (!pin) return
    const started = Date.now()
    const every = setInterval(() => {
      if (Date.now() - started > 10 * 60 * 1000) return setPin(null)
      void unwrap(api.GET('/api/v1/me/plex/pin/{id}', { params: { path: { id: pin.id }, query: { client_id: pin.client_id } } })).then(
        (plex) => {
          if (!plex) return
          setPin(null)
          onSignedIn(plex)
        },
        (e: Error) => {
          setPin(null)
          notice.set(e.message)
        },
      )
    }, 2000)
    return () => clearInterval(every)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per code
  }, [pin?.id])

  async function start() {
    try {
      setPin(await unwrap(api.POST('/api/v1/me/plex/pin')))
    } catch (e) {
      notice.set((e as Error).message)
    }
  }
  return pin ? (
    <View style={{ gap: space[3], alignItems: 'flex-start' }}>
      <Text style={[type.bodySm, { color: colors.foreground }]}>Scan this with your phone, or go to plex.tv/link, and enter this code:</Text>
      <Text accessibilityLabel={`Code ${pin.code.split('').join(' ')}`} style={{ fontSize: px(40), letterSpacing: px(6), fontWeight: '600', color: colors.foreground }}>
        {pin.code}
      </Text>
      <QrLink url="https://plex.tv/link" label="Open Plex" size={px(128)} />
      <Text accessibilityLiveRegion="polite" style={[type.bodySm, { color: colors.muted }]}>
        Waiting for Plex…
      </Text>
      <Button ghost label="Cancel" onPress={() => setPin(null)} />
    </View>
  ) : (
    <Button primary label="Sign in with Plex" onPress={() => void start()} />
  )
}
