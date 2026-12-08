import type { Schemas } from '@lithium/api-client'
import { problemMessage, unwrap } from '@lithium/core'
import { Delete } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { api, setToken } from '@/lib/connection'
import { isOwnServer, localSecret } from '@/lib/desktop'
import { useTitle } from '@/lib/head'
import { enter, household, unlock } from '@/lib/household'
import { refreshLibraries } from '@/lib/libraries'
import { Link, useNav, reloadHome } from '@/lib/nav'
import { session, useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

export const layout = 'bare'

/** A profile; in a household, its people (owners and admins enter with their password). */
type Choosable = Schemas['Profile'] & { password?: boolean; owner?: boolean }

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

export default function Profiles() {
  useTitle('Who’s watching? · Lithium')
  const { user } = useSession()
  const navigate = useNav()
  const [profiles, setProfiles] = useState<Choosable[] | null>(null)
  const [chosen, setChosen] = useState<Choosable | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const display = useRef<HTMLParagraphElement>(null)

  const local = household.use()
  const [password, setPassword] = useState('')
  useEffect(() => {
    const people: Promise<Choosable[]> = local
      ? Promise.resolve(local.shared.people.map((p, i) => ({ id: i + 1, uid: p.uid, display_name: p.name, avatar_url: null, has_pin: p.has_pin, password: p.role !== 'person', owner: p.role === 'owner' })))
      : unwrap(api().GET('/api/v1/profiles'))
    void people.then((found) => {
      setProfiles(found)
      // `?pick=<id>` (the command palette's "Switch to …"): that profile, straight to its PIN.
      const pick = Number(new URLSearchParams(location.search).get('pick'))
      const picked = found.find((p) => p.id === pick)
      if (picked) void choose(picked)
    })
  }, [])

  // The keypad's first key takes focus when it appears.
  useEffect(() => {
    if (chosen && !chosen.password) document.querySelector<HTMLElement>('[data-pin-key="1"]')?.focus()
  }, [chosen])

  async function switchTo(profile: Choosable, code: string) {
    setBusy(true)
    if (local) {
      try {
        if (profile.password) await unlock(code)
        await enter(profile.uid, profile.password ? undefined : code || undefined)
        // A fresh start as them: their libraries, queue and last page.
        reloadHome()
      } catch (e) {
        setBusy(false)
        setPin('')
        setPassword('')
        const message = (e as Error).message
        setError(message === 'wrong' ? 'That PIN isn’t right.' : message)
      }
      return
    }
    // Not `unwrap`: here a 401 means a wrong PIN, not an expired session.
    const { data, response } = await api()
      .POST('/api/v1/auth/switch', { body: { user_id: profile.id, pin: code || undefined } })
      .catch(() => ({ data: undefined, response: { ok: false, status: 0 } as Response }))
    setBusy(false)
    if (response.ok && data) {
      setToken(data.token)
      session.user.set(data.user)
      await refreshLibraries()
      await navigate('/')
      return
    }
    setPin('')
    setError(
      response.status === 401
        ? 'That PIN isn’t right.'
        : response.status === 429
          ? 'Too many wrong tries. Wait a few minutes and try again.'
          : problemMessage(response.status, null),
    )
  }

  async function choose(profile: Choosable) {
    setError('')
    setPin('')
    // This computer's own household: its owner's password is in the keychain, never typed.
    const master = local?.shared.servers.find((s) => s.key === local.shared.master)
    if (profile.owner && master && isOwnServer(master.url)) {
      const secret = await localSecret().catch(() => null)
      if (secret) return switchTo(profile, secret)
    }
    if (profile.has_pin || profile.password) setChosen(profile)
    else await switchTo(profile, '')
  }

  const press = (key: string) => {
    setError('')
    setPin((p) => (p.length < 8 ? p + key : p))
  }

  // Keyboard entry; read through a ref so the listener sees the latest state.
  const state = useRef({ chosen, pin })
  state.current = { chosen, pin }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const { chosen: profile, pin: code } = state.current
      if (!profile || profile.password) return
      if (/^[0-9]$/.test(event.key)) {
        // Typed on a keyboard: leave the keypad so Enter submits instead of pressing a key.
        press(event.key)
        display.current?.focus()
      } else if (event.key === 'Backspace') {
        event.preventDefault() // deletes a digit, doesn't go back
        setPin(code.slice(0, -1))
      } else if (event.key === 'Enter' && code.length >= 4 && !(event.target instanceof HTMLButtonElement)) void switchTo(profile, code)
      else if (event.key === 'Escape') {
        event.preventDefault()
        setChosen(null)
      }
    }
    // Captured: before the app's Escape-goes-back, so Escape returns to the list instead.
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- state is read through the ref
  }, [])

  return (
    <div className="flex w-full max-w-4xl flex-col items-center gap-12 text-center">
      {!chosen ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Who’s watching?</h1>
          {!profiles ? (
            <div className="flex gap-8" aria-busy="true">
              {[1, 2, 3].map((n) => (
                <Skeleton key={n} className="size-32 rounded-full" />
              ))}
            </div>
          ) : (
            <ul className="flex flex-wrap justify-center gap-8">
              {profiles.map((profile) => (
                <li key={profile.id}>
                  <button
                    type="button"
                    className="group flex w-40 flex-col items-center gap-4 rounded-xl p-3 transition-colors hover:bg-surface"
                    disabled={busy}
                    onClick={() => void choose(profile)}
                  >
                    <UserAvatar name={profile.display_name} seed={profile.uid} url={profile.avatar_url} size="xl" />
                    <span className="text-lg font-medium">{profile.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {profiles && !profiles.length && !local && (
            <p className="max-w-md text-muted-foreground">Nobody else can be switched to yet. People appear here once they set a profile PIN in Settings.</p>
          )}
          <Button asChild variant="ghost" size="lg">
            <Link to="/">Back to {user?.display_name ?? 'Lithium'}</Link>
          </Button>
        </>
      ) : chosen.password ? (
        <form
          className="flex flex-col items-center gap-6"
          aria-labelledby="password-title"
          onSubmit={(e) => {
            e.preventDefault()
            if (password) void switchTo(chosen, password)
          }}
        >
          <UserAvatar name={chosen.display_name} seed={chosen.uid} url={chosen.avatar_url} size="lg" />
          <div>
            <h1 id="password-title" className="text-2xl font-semibold tracking-tight">
              {chosen.display_name}’s password
            </h1>
            <p className="mt-2 h-6 text-danger" role="alert">
              {error}
            </p>
          </div>
          <Input autoFocus type="password" autoComplete="current-password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-72" />
          <Button type="submit" size="lg" disabled={busy || !password}>
            {busy ? 'Opening…' : 'Enter'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setChosen(null)}>
            Choose someone else
          </Button>
        </form>
      ) : (
        <section className="flex flex-col items-center gap-8" aria-labelledby="pin-title">
          <UserAvatar name={chosen.display_name} seed={chosen.uid} url={chosen.avatar_url} size="lg" />
          <div>
            <h1 id="pin-title" className="text-2xl font-semibold tracking-tight">
              Enter {chosen.display_name}’s PIN
            </h1>
            <p className="mt-2 h-6 text-danger" role="alert">
              {error}
            </p>
          </div>
          <p ref={display} tabIndex={-1} className="flex h-4 gap-3 outline-none" aria-label={`${pin.length} digits entered`}>
            {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
              <span key={i} className={cn('size-4 rounded-full border-2', i < pin.length ? 'border-primary bg-primary' : 'border-muted-foreground')} />
            ))}
          </p>
          <div className="grid grid-cols-3 gap-3">
            {keys.map((key) => (
              <Button key={key} data-pin-key={key} variant="secondary" className="size-16 text-2xl" disabled={busy} onClick={() => press(key)}>
                {key}
              </Button>
            ))}
            <Button variant="ghost" className="size-16" aria-label="Delete last digit" disabled={busy || !pin} onClick={() => setPin(pin.slice(0, -1))}>
              <Delete className="size-6" />
            </Button>
            <Button data-pin-key="0" variant="secondary" className="size-16 text-2xl" disabled={busy} onClick={() => press('0')}>
              0
            </Button>
            <Button className="size-16 text-lg" disabled={busy || pin.length < 4} onClick={() => void switchTo(chosen, pin)}>
              OK
            </Button>
          </div>
          <Button variant="ghost" onClick={() => setChosen(null)}>
            Choose someone else
          </Button>
        </section>
      )}
    </div>
  )
}
