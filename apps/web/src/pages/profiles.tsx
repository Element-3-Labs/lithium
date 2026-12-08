import { Delete } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTitle } from '@/lib/head'
import { Link, reloadHome } from '@/lib/nav'
import { enter, family, isCurrent, type Member } from '@/lib/profiles'
import { useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

export const layout = 'bare'

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/** Who's watching: the account holder and their profiles, each opened on every server at once. */
export default function Profiles() {
  useTitle('Who’s watching? · Lithium')
  const { user } = useSession()
  const [profiles, setProfiles] = useState<Member[] | null>(null)
  const [chosen, setChosen] = useState<Member | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const display = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    void family().then((found) => {
      const others = found.filter((p) => !isCurrent(p, user))
      setProfiles(others)
      // `?pick=<uid>` (the command palette's "Switch to …"): that profile, straight to its PIN.
      const pick = new URLSearchParams(location.search).get('pick')
      const picked = others.find((p) => Object.values(p.on).some((o) => o.uid === pick))
      if (picked) void choose(picked)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for whoever is in now
  }, [])

  // The keypad's first key takes focus when it appears.
  useEffect(() => {
    if (chosen) document.querySelector<HTMLElement>('[data-pin-key="1"]')?.focus()
  }, [chosen])

  async function switchTo(profile: Member, code: string) {
    setBusy(true)
    try {
      await enter(profile, code || undefined)
      // A fresh start as them: their libraries, queue and last page.
      reloadHome()
    } catch (e) {
      setBusy(false)
      setPin('')
      const message = (e as Error).message
      setError(message === 'wrong' ? 'That PIN isn’t right.' : message)
    }
  }

  async function choose(profile: Member) {
    setError('')
    setPin('')
    if (profile.has_pin) setChosen(profile)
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
      if (!profile) return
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
            <ul className="flex flex-wrap justify-center gap-8" data-arrival>
              {profiles.map((profile) => (
                <li key={profile.uid}>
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
          <p className="h-6 text-danger" role="alert">
            {error}
          </p>
          {profiles && !profiles.length && (
            <p className="max-w-md text-muted-foreground">
              No profiles yet. Add your family in{' '}
              <Link to="/settings/profiles" className="underline underline-offset-4">
                Settings → Profiles
              </Link>
              : each one gets their own history, libraries and age limit.
            </p>
          )}
          <Button asChild variant="ghost" size="lg">
            <Link to="/">Back to {user?.display_name ?? 'Lithium'}</Link>
          </Button>
        </>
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
