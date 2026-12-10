import type { Schemas } from '@lithium/api-client'
import { ApiError, unwrap } from '@lithium/core'
import { History } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { Button, Field } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { APPROVAL_MS, importLine, SCROBBLER_LABEL, type ScrobblerKind, scrobblersStatus, sentLine } from '@/lib/scrobblers'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Alert, Muted, SettingsCard, SwitchRow } from './Settings'

type Scrobblers = Schemas['Scrobblers']
type Linked = Schemas['Scrobbler']

/**
 * The person's listening histories (web components/settings/ListeningHistory.tsx): what they play goes
 * there, and their past plays come here. Last.fm's approval page opens on a phone, from its QR code.
 */
export function ListeningHistory() {
  const { api } = useSession()
  const [scrobblers, setScrobblers] = useState<Scrobblers | null>(null)
  const [missing, setMissing] = useState(false)
  const load = async () => {
    try {
      setScrobblers(await unwrap(api.GET('/api/v1/me/scrobblers')))
    } catch (e) {
      // A server from before listening histories doesn't know the route.
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else notice.set((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per server
  }, [api])
  // An import runs on the server: look again until it's done.
  const importing = scrobblers?.linked.some((l) => l.importing)
  useEffect(() => {
    if (!importing) return
    const every = setInterval(() => void load(), 2000)
    return () => clearInterval(every)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- while importing
  }, [importing])

  if (missing) return null
  const linkedOf = (kind: ScrobblerKind) => scrobblers?.linked.find((l) => l.kind === kind)
  return (
    <SettingsCard icon={History} title="Listening history" scope="account" status={scrobblersStatus(scrobblers)}>
      <Muted>Tracks you play to the end, here or in music apps, go to your ListenBrainz or Last.fm account. Your past plays there can come into Lithium too.</Muted>
      {scrobblers && (
        <View style={{ gap: space[4] }}>
          <Service kind="listenbrainz" linked={linkedOf('listenbrainz')} onChange={setScrobblers} />
          <Service kind="lastfm" linked={linkedOf('lastfm')} available={scrobblers.lastfm_available} onChange={setScrobblers} />
        </View>
      )}
    </SettingsCard>
  )
}

function Service({ kind, linked, available = true, onChange }: { kind: ScrobblerKind; linked: Linked | undefined; available?: boolean; onChange: (s: Scrobblers) => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const label = SCROBBLER_LABEL[kind]
  const path = { params: { path: { kind } } }
  const run = async (call: () => Promise<Scrobblers | undefined | null>, done?: string) => {
    try {
      const next = await call()
      if (next) onChange(next)
      if (done) notice.set(done)
    } catch (e) {
      notice.set((e as Error).message)
    }
  }
  const imported = linked && importLine(linked)
  return (
    <View accessibilityLabel={label} style={{ gap: space[3], borderRadius: radius.lg, backgroundColor: theme.background, padding: space[5] }}>
      {linked ? (
        <SwitchRow title={label} on={linked.enabled} onChange={(enabled) => void run(() => unwrap(api.PATCH('/api/v1/me/scrobblers/{kind}', { ...path, body: { enabled } })))} />
      ) : (
        <Text accessibilityRole="header" style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
          {label}
        </Text>
      )}
      {linked ? (
        <>
          <Text style={[type.bodySm, { color: colors.muted }]}>
            Linked as <Text style={{ fontWeight: '500', color: colors.foreground }}>{linked.name}</Text>
            {sentLine(linked)}
          </Text>
          <Alert>{linked.last_error}</Alert>
          {imported ? <Muted>{imported}</Muted> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
            <Button label="Import past plays" disabled={linked.importing} onPress={() => void run(() => unwrap(api.POST('/api/v1/me/scrobblers/{kind}/import', path)))} />
            <Button
              ghost
              label="Unlink"
              onPress={() =>
                void run(async () => {
                  await unwrap(api.DELETE('/api/v1/me/scrobblers/{kind}', path))
                  return unwrap(api.GET('/api/v1/me/scrobblers'))
                }, `${label} unlinked`)
              }
            />
          </View>
        </>
      ) : kind === 'listenbrainz' ? (
        <ListenbrainzLink onLinked={(s) => void run(async () => s, 'ListenBrainz linked')} />
      ) : available ? (
        <LastfmLink onLinked={(s) => void run(async () => s, 'Last.fm linked')} />
      ) : (
        <Muted>Last.fm needs an API key on this server: an admin can add one in the server’s settings, under Posters and info.</Muted>
      )}
    </View>
  )
}

function ListenbrainzLink({ onLinked }: { onLinked: (s: Scrobblers) => void }) {
  const { api } = useSession()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      onLinked(await unwrap(api.PUT('/api/v1/me/scrobblers/{kind}', { params: { path: { kind: 'listenbrainz' } }, body: { token: token.trim() } })))
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: space[3], alignItems: 'flex-start' }}>
      <Field label="User token" value={token} onChangeText={setToken} onSubmitEditing={() => token.trim() && void submit()} />
      <Button primary label="Link" disabled={busy || !token.trim()} onPress={() => void submit()} />
      <Muted>Find it in your ListenBrainz settings.</Muted>
      <QrLink url="https://listenbrainz.org/settings/" label="Your ListenBrainz settings" size={px(128)} />
    </View>
  )
}

function LastfmLink({ onLinked }: { onLinked: (s: Scrobblers) => void }) {
  const { api } = useSession()
  const [approval, setApproval] = useState<Schemas['LastfmApproval'] | null>(null)

  // Waits for the person to approve Lithium on last.fm (a token lasts an hour).
  useEffect(() => {
    if (!approval) return
    const started = Date.now()
    const every = setInterval(() => {
      if (Date.now() - started > APPROVAL_MS) return setApproval(null)
      void unwrap(api.PUT('/api/v1/me/scrobblers/{kind}', { params: { path: { kind: 'lastfm' } }, body: { token: approval.token } })).then(
        (linked) => {
          setApproval(null)
          onLinked(linked)
        },
        (e: Error) => {
          if (e instanceof ApiError && e.status === 409) return
          setApproval(null)
          notice.set(e.message)
        },
      )
    }, 3000)
    return () => clearInterval(every)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per approval
  }, [approval?.token])

  async function connect() {
    try {
      setApproval(await unwrap(api.POST('/api/v1/me/scrobblers/lastfm/approval')))
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  return approval ? (
    <View style={{ gap: space[3], alignItems: 'flex-start' }}>
      <Text style={[type.bodySm, { color: colors.foreground }]}>Approve Lithium on Last.fm: scan this with your phone, then come back here.</Text>
      <QrLink url={approval.url} label="Open Last.fm" />
      <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={[type.bodySm, { color: colors.muted }]}>
        Waiting for Last.fm…
      </Text>
      <Button ghost label="Cancel" onPress={() => setApproval(null)} />
    </View>
  ) : (
    <Button primary label="Connect Last.fm" onPress={() => void connect()} />
  )
}
