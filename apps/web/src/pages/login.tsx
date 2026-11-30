import { type ApiError, unwrap } from '@lithium/core'
import { type FormEvent, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, deviceName, setToken } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { Link, useNav } from '@/lib/nav'
import { entry } from '@/lib/servers'
import { session } from '@/lib/session'

export const layout = 'bare'

export default function Login() {
  useTitle('Sign in · Lithium')
  const [params] = useSearchParams()
  const navigate = useNav()
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function signIn(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await unwrap(api().POST('/api/v1/auth/login', { body: { ...form, device_name: deviceName() } }))
      setToken(result.token)
      session.user.set(result.user)
      const next = params.get('next')
      await navigate(next?.startsWith('/') ? next : '/')
    } catch (e) {
      const status = (e as ApiError).status
      setError(status === 401 ? 'That username and password don’t match.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex w-full max-w-sm flex-col gap-6 rounded-xl bg-surface p-8 sm:p-10" onSubmit={signIn}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in to Lithium</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {params.has('server') && entry()?.name ? `Use the account the owner of “${entry()?.name}” made for you.` : 'Use the account the owner made for you.'}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="login-username">Username</Label>
        <Input
          id="login-username"
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          required
          autoComplete="username"
          autoFocus
          className="h-11"
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="login-password">Password</Label>
        <Input
          id="login-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          type="password"
          required
          autoComplete="current-password"
          className="h-11"
        />
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={busy}>
        Sign in
      </Button>
      <Link to="/connect" className="text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        Use servers from another device instead
      </Link>
    </form>
  )
}
