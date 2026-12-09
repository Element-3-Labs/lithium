import type { Schemas } from '@lithium/api-client'
import { ApiError, timeAgo, unwrap } from '@lithium/core'
import { KeyRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CardGrid } from '@/components/SettingsCard'
import ListeningHistory from '@/components/settings/ListeningHistory'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { entry } from '@/lib/servers'

/** Each server's music app password is its own: choosing another server reloads the page. */
export const keyByFullPath = true

/** The server's address as an app on this network reaches it. */
const serverUrl = (key: string | null) => entry(key)?.url || location.origin

/** One sign-in detail, read-only, with its Copy button. */
function Detail({ id, label, value, mono }: { id: string; label: string; value: string; mono?: boolean }) {
  const field = useRef<HTMLInputElement>(null)
  const copy = () => void copyText(value, field.current).then((ok) => toast(ok ? `${label} copied` : 'Press Ctrl+C (or ⌘C) to copy it.'))
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex max-w-lg gap-3">
        <Input id={id} ref={field} readOnly value={value} className={mono ? 'font-mono' : undefined} onFocus={(e) => e.target.select()} />
        <Button variant="secondary" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}>
          Copy
        </Button>
      </div>
    </div>
  )
}

export default function Page() {
  const key = usePersonalServer()
  useTitle('Music apps · Lithium')
  const [access, setAccess] = useState<Schemas['SubsonicAccess'] | null>(null)
  const [password, setPassword] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const load = async () => {
    try {
      setAccess(await unwrap(api().GET('/api/v1/me/subsonic')))
      setFailed(null)
    } catch (e) {
      // A server from before music apps doesn't know the route.
      setFailed(e instanceof ApiError && e.status === 404 ? 'This server doesn’t offer music apps yet. Update Lithium on it, then come back here.' : (e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [])

  async function make() {
    try {
      const made = await unwrap(api().POST('/api/v1/me/subsonic'))
      setPassword(made.password)
      setAccess(made)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function turnOff() {
    try {
      await unwrap(api().DELETE('/api/v1/me/subsonic'))
      setPassword(null)
      await load()
      toast('Music apps can’t sign in anymore')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const status = !access ? '' : access.enabled ? `On · ${access.last_used_at ? `last used ${timeAgo(access.last_used_at)}` : 'not used yet'}` : 'Off'

  return (
    <SettingsLayout
      title="Music apps"
      description="Play your music in apps made for Subsonic or Jellyfin servers. They sign in with a music app password, never your Lithium password."
      cards
    >
      <CardGrid>
        <SettingsSection icon={KeyRound} title="Sign-in details" scope="account" status={status} defaultOpen>
          {failed && (
            <p role="alert" className="text-sm text-muted-foreground">
              {failed}
            </p>
          )}
          {access && (
            <div className="flex flex-col gap-6" data-arrival>
              <p className="text-sm text-muted-foreground">
                In the app, add a server with these details. It works on your home network, or through your own web address for this server. Lithium’s remote access doesn’t reach these apps.
              </p>
              <div className="flex flex-col gap-2">
                <Detail id="music-subsonic" label="Subsonic server address" value={serverUrl(key)} />
                <p className="text-sm text-muted-foreground">Works with Symfonium, Feishin, Tempo, Substreamer and Amperfy: add a Subsonic (or Navidrome) server.</p>
              </div>
              <div className="flex flex-col gap-2">
                <Detail id="music-jellyfin" label="Jellyfin server address" value={serverUrl(key)} />
                <p className="text-sm text-muted-foreground">Works with Finamp, Manet, Feishin and Music Assistant: add a Jellyfin server.</p>
              </div>
              <Detail id="music-username" label="Username" value={access.username} />
              {password ? (
                <div className="flex flex-col gap-2 rounded-lg bg-background p-5">
                  <Detail id="music-password" label="Music app password" value={password} mono />
                  <p className="text-sm text-muted-foreground">Copy it now: it’s shown only this once. Anyone who has it can play your music.</p>
                </div>
              ) : access.enabled ? (
                <p className="text-sm text-muted-foreground">
                  Your music app password was made {timeAgo(access.created_at ?? '')}
                  {access.last_used_at ? `, and an app last used it ${timeAgo(access.last_used_at)}.` : '. No app has used it yet.'} Lost it? Make a new one: apps using the old one need the new one.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">Make a music app password, then enter it in the app. Subsonic and Jellyfin apps use the same one.</p>
              )}
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void make()} variant={access.enabled ? 'secondary' : 'default'}>
                  {access.enabled ? 'Make a new password' : 'Make a password'}
                </Button>
                {access.enabled && (
                  <Button variant="ghost" onClick={() => void turnOff()}>
                    Turn off
                  </Button>
                )}
              </div>
            </div>
          )}
        </SettingsSection>
        <ListeningHistory />
      </CardGrid>

      <p className="mt-8 text-sm text-muted-foreground">
        Which apps work, and what they can do:{' '}
        <a href={`https://lithium.stream/docs/music-apps/#server=${encodeURIComponent(serverUrl(key))}`} target="_blank" rel="noopener" className="text-primary underline underline-offset-2">
          the documentation
        </a>
        .
      </p>
    </SettingsLayout>
  )
}
