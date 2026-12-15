import type { Schemas } from '@lithium/api-client'
import { togetherCode, togetherMembers, unwrap } from '@lithium/core'
import { UsersRound } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useServerEvents } from '@/lib/events'
import { notice } from '@/lib/queue'
import { useServers, useSession } from '@/lib/session'
import { joinTogether, leaveTogether, onTogetherEvent, together, togetherAsk } from '@/lib/together'
import { colors, space, type } from '@/theme'
import { IconButton } from './player/Controls'
import { Button, Dialog, ErrorText, Field } from './ui'

/**
 * Watch together, app-wide (web components/TogetherHost.tsx): the group's changes, an invite's
 * question ("Join" / "Not now"), and "Join a group" by its code.
 */
export function TogetherHost() {
  const { key } = useSession()
  const { inUse, apiFor } = useServers()
  const ask = togetherAsk.use()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useServerEvents((event) => {
    if (event.type === 'together.invite') {
      const { code: invited, title, from } = event.data as { code: string; title: string; from: string }
      togetherAsk.set({ server: event.server, code: invited, title, from })
      return
    }
    if (onTogetherEvent(event.type, event.data, event.server)) notice.set('The group watching together has ended.')
  }, null)

  async function join(typed: string, first: string) {
    setBusy(true)
    setError('')
    try {
      const order = [first, ...inUse.map((s) => s.key).filter((k) => k !== first)].map((k) => ({ key: k, api: apiFor(k) }))
      await joinTogether(typed, order)
      togetherAsk.set(null)
      setCode('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const close = () => {
    togetherAsk.set(null)
    setError('')
  }
  if (!ask) return null
  // An invite: its code is known.
  if (ask.code) {
    return (
      <Dialog open onClose={close} title={`Watch ${ask.title} together?`} description={`${ask.from} invites you.`}>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[3] }}>
          <Button ghost label="Not now" onPress={close} />
          <Button primary autoFocus label="Join" disabled={busy} onPress={() => void join(ask.code, ask.server)} />
        </View>
      </Dialog>
    )
  }
  return (
    <Dialog open onClose={close} title="Join a group" description="Type the code of the group watching together. Whoever started it sees it in their player.">
      <Field label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={12} onSubmitEditing={() => void join(code, key ?? ask.server)} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[3] }}>
        <Button ghost label="Cancel" onPress={close} />
        <Button primary label="Join" disabled={busy || togetherCode(code).length < 6} onPress={() => void join(code, key ?? ask.server)} />
      </View>
    </Dialog>
  )
}

/** In the player while its title is watched together: who's in, the code, invite someone, leave. */
export function TogetherButton() {
  const current = together.use()
  const [open, setOpen] = useState(false)
  const [invitees, setInvitees] = useState<Schemas['Invitee'][] | null>(null)
  const [said, setSaid] = useState('')
  if (!current) return null
  const { group, me, api } = current
  const waitingFor = group.members.filter((m) => m.buffering && m.key !== me).map((m) => m.name)

  function show() {
    setOpen(true)
    setSaid('')
    if (!invitees) void unwrap(api.GET('/api/v1/together/invitees')).then(setInvitees, () => setInvitees([]))
  }
  async function invite(person: Schemas['Invitee']) {
    try {
      await unwrap(api.POST('/api/v1/together/{code}/invite', { params: { path: { code: group.code } }, body: { user_id: person.id } }))
      setSaid(`${person.name} is invited.`)
    } catch (e) {
      setSaid((e as Error).message)
    }
  }

  return (
    <>
      <IconButton label={`Watching together with ${togetherMembers(group, me)}`} icon={UsersRound} active text={String(group.members.length)} onPress={show} />
      <Dialog open={open} onClose={() => setOpen(false)} title={`Code to join: ${group.code}`} description={togetherMembers(group, me)}>
        {waitingFor.length > 0 && <Text style={[type.bodySm, { color: colors.muted }]}>Waiting for {waitingFor.join(', ')}…</Text>}
        {said ? <Text style={[type.bodySm, { color: colors.foreground }]}>{said}</Text> : null}
        <Text style={[type.bodySm, { color: colors.muted }]}>Invite</Text>
        {!invitees ? null : invitees.length === 0 ? (
          <Text style={[type.bodySm, { color: colors.muted }]}>No one else on this server: share the code.</Text>
        ) : (
          invitees.map((person, i) => <Button key={person.id} autoFocus={i === 0} label={person.name} onPress={() => void invite(person)} />)
        )}
        <Button
          ghost
          label="Leave the group"
          onPress={() => {
            setOpen(false)
            void leaveTogether()
          }}
        />
      </Dialog>
    </>
  )
}
