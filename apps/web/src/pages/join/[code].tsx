import type { Schemas } from '@lithium/api-client'
import { type ApiError, plural, unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api, deviceName, setToken } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { Link, useNav } from '@/lib/nav'
import { session, useSession } from '@/lib/session'

export const layout = 'bare'

export default function Join() {
  useTitle('Join · Lithium')
  const code = String(useParams().code)
  const { user } = useSession()
  const navigate = useNav()
  const [invite, setInvite] = useState<Schemas['InviteInfo'] | null>(null)
  const [problem, setProblem] = useState<'gone' | 'used' | 'error' | null>(null)
  const [form, setForm] = useState({ display_name: '', username: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    unwrap(api().GET('/api/v1/join/{code}', { params: { path: { code } } })).then(setInvite, (e: ApiError) =>
      setProblem(e.status === 404 ? 'gone' : e.status === 409 ? 'used' : 'error'),
    )
  }, [code])

  async function join(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await unwrap(api().POST('/api/v1/join/{code}', { params: { path: { code } }, body: { ...form, device_name: deviceName() } }))
      setToken(result.token)
      session.user.set(result.user)
      await navigate('/')
    } catch (e) {
      if ((e as ApiError).status === 404) setProblem('gone')
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-6 rounded-xl bg-surface p-8 sm:p-10">
      {!invite && !problem ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : problem ? (
        <>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {problem === 'used' ? 'This invite was already used' : problem === 'gone' ? 'This invite link no longer works' : 'Can’t open this invite'}
            </h1>
            <p className="mt-2 text-muted-foreground">
              {problem === 'used'
                ? 'If you made an account with it, sign in with your username and password.'
                : problem === 'gone'
                  ? 'It may have expired or been revoked. Ask the person who sent it for a new link.'
                  : 'The server didn’t answer as expected. Try again in a moment.'}
            </p>
          </div>
          <Button asChild size="lg">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </>
      ) : (
        invite && (
          <form className="flex flex-col gap-6" onSubmit={join}>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Join {invite.server_name}</h1>
              <p className="mt-2 text-muted-foreground">
                {invite.invited_by} invited you to{' '}
                {invite.role === 'admin'
                  ? 'watch and help manage this Lithium server.'
                  : `watch ${plural(invite.library_count, 'library', 'libraries')} on this Lithium server.`}{' '}
                Pick the name and password you’ll sign in with.
              </p>
            </div>
            {user && (
              <p className="rounded-md bg-surface-raised px-4 py-3 text-sm">
                You’re signed in as {user.display_name}. Joining signs this browser in as the new account.
              </p>
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor="join-name">Your name</Label>
              <Input
                id="join-name"
                value={form.display_name}
                onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                required
                maxLength={100}
                autoComplete="name"
                autoFocus
                className="h-11"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="join-username">Username</Label>
              <Input
                id="join-username"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                required
                pattern="[A-Za-z0-9._\-]{1,64}"
                title="Letters, digits, dots, dashes or underscores"
                autoComplete="username"
                className="h-11"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="join-password">Password</Label>
              <Input
                id="join-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="h-11"
              />
              <p className="text-sm text-muted-foreground">At least 8 characters.</p>
            </div>
            {error && (
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={busy}>
              Create account
            </Button>
          </form>
        )
      )}
    </div>
  )
}
