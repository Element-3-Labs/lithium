import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import Choice from '@/components/Choice'
import { EXPIRY, LevelChoice, type Scope, expiresDays } from '@/components/settings/AgentLevel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/UserAvatar'
import { useTitle } from '@/lib/head'
import { api, isAdminOf, servers } from '@/lib/servers'

export const layout = 'bare'

/**
 * An agent (Claude Code, Codex, Cursor…) asks to use this server: the person chooses who it acts
 * as, what it may do and for how long, and the browser goes back to the agent with the answer.
 */
export default function ConnectAgent() {
  useTitle('Connect an agent · Lithium')
  const [params] = useSearchParams()
  const request = params.get('request') ?? ''
  // The server whose page this is: the agent signs in to it, whatever else this browser knows.
  const own = servers.get().find((s) => s.url === '') ?? servers.get()[0]
  const [agent, setAgent] = useState<Schemas['AgentRequest'] | null>(null)
  const [family, setFamily] = useState<Schemas['Profile'][]>([])
  const [problem, setProblem] = useState('')
  const [person, setPerson] = useState<number | null>(null)
  const [scope, setScope] = useState<Scope>('control')
  const [expiry, setExpiry] = useState('90')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<'connected' | 'cancelled' | null>(null)

  useEffect(() => {
    if (!own?.user || !request) return
    const client = api(own.key)
    unwrap(client.GET('/api/v1/oauth/requests/{id}', { params: { path: { id: request } } })).then(setAgent, (e: ApiError) =>
      setProblem(e.status === 404 ? 'This sign-in has expired or was already answered. Start again from your agent.' : e.message),
    )
    unwrap(client.GET('/api/v1/me/profiles')).then(setFamily, () => setFamily([]))
  }, [own?.key, own?.user, request])

  if (own && !own.user) {
    return <Navigate to={`/login?server=${encodeURIComponent(own.key)}&next=${encodeURIComponent(`/connect-agent?request=${request}`)}`} replace />
  }

  const holder = family.find((p) => p.holder)
  const profiles = family.filter((p) => !p.holder)
  // A profile acts within its own rights: "Run the server" is for the admin account itself.
  const admin = person === null && isAdminOf(own)
  const pickPerson = (value: string) => {
    const id = value === 'me' ? null : Number(value)
    setPerson(id)
    if (id !== null && scope === 'manage') setScope('control')
  }

  async function answer(connect: boolean) {
    if (!own) return
    setBusy(true)
    try {
      const path = { params: { path: { id: request } } }
      const result = connect
        ? await unwrap(api(own.key).POST('/api/v1/oauth/requests/{id}/approve', { ...path, body: { profile_id: person, scope, expires_days: expiresDays(expiry) } }))
        : await unwrap(api(own.key).POST('/api/v1/oauth/requests/{id}/deny', path))
      setDone(connect ? 'connected' : 'cancelled')
      location.assign(result.redirect)
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const name = agent?.client_name ?? 'An agent'
  return (
    <div className="flex w-full max-w-md flex-col gap-6 rounded-xl bg-surface p-8 sm:p-10">
      {done ? (
        <div role="status" className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{done === 'connected' ? 'Connected' : 'Not connected'}</h1>
          <p className="text-muted-foreground">
            {done === 'connected' ? `You can go back to ${name}. It appears on Agents & API, where you can disconnect it.` : `${name} was told you said no. You can close this page.`}
          </p>
        </div>
      ) : problem ? (
        <div role="alert" className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Can’t connect</h1>
          <p className="text-muted-foreground">{problem}</p>
        </div>
      ) : !request ? (
        <p className="text-muted-foreground">Open this page from your agent: it starts the sign-in.</p>
      ) : !agent ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Connect {name} to Lithium</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {name} asks to use {own?.name ? `“${own.name}”` : 'this server'} for you. It gets back to {agent.return_to} once you answer.
            </p>
          </div>
          {holder && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Act as</legend>
              {[holder, ...profiles].map((p) => {
                const value = p.holder ? 'me' : String(p.id)
                const checked = (person === null ? 'me' : String(person)) === value
                return (
                  <label key={p.uid} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-foreground/5 has-focus-visible:ring-2 has-focus-visible:ring-ring">
                    <input type="radio" name="person" value={value} checked={checked} onChange={() => pickPerson(value)} className="size-4 accent-primary" data-arrival={p.holder ? '' : undefined} />
                    <UserAvatar name={p.display_name} seed={p.uid} url={p.avatar_url} size="sm" server={own?.key} />
                    <span>{p.holder ? `${p.display_name} (you)` : p.display_name}</span>
                  </label>
                )
              })}
            </fieldset>
          )}
          <LevelChoice value={scope} onChange={setScope} admin={admin} />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Stops working after</span>
            <Choice value={expiry} onChange={setExpiry} options={EXPIRY} aria-label="Stops working after" />
          </div>
          <div className="flex gap-3">
            <Button size="lg" disabled={busy} onClick={() => void answer(true)}>
              Connect
            </Button>
            <Button size="lg" variant="ghost" disabled={busy} onClick={() => void answer(false)}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
