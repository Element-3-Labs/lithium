import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { Download, Heart, Loader2, RotateCw, Server, Share2 } from 'lucide-react'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { useTitle } from '@/lib/head'
import { shell } from '@/lib/connection'
import { checkDesktopUpdate, desktopUpdate, installDesktopUpdate, isDesktop, type DesktopUpdate } from '@/lib/desktop'
import { feedbackPlatform, serverDiagnostics } from '@/lib/feedback'
import { api, isAdminOf, type ServerEntry, useServers } from '@/lib/servers'
import { openShare } from '@/lib/shareLithium'
import { isNewer, latestVersion } from '@/lib/latestRelease'
import { canShare, canSponsor, openSponsor } from '@/lib/sponsor'
import { Link } from '@/lib/nav'
import { titlePath } from '@/lib/requests'
import { cn } from '@/lib/utils'

const repo = 'https://github.com/Element-3-Labs/lithium'

/** What this app is: its version and build, where it runs, and the version of each signed-in server. */
export default function Page() {
  useTitle('About · Lithium')
  const servers = useServers().filter((s) => s.user)
  const [versions, setVersions] = useState<Record<string, string>>({})
  /** Bumped when a server was updated, to read the versions again. */
  const [updated, setUpdated] = useState(0)
  const keys = servers.map((s) => s.key).join()
  useEffect(() => {
    let current = true
    void serverDiagnostics().then((answers) => {
      if (!current) return
      const found: Record<string, string> = {}
      for (const [key, answer] of Object.entries(answers)) {
        const d = answer as { version?: string; os?: string; arch?: string }
        found[key] = d.version ? `${d.version} · ${d.os} ${d.arch}` : 'Not reachable'
      }
      setVersions(found)
    })
    return () => void (current = false)
  }, [keys, updated])

  const built = new Date(__APP_BUILT__)
  const app: [string, string][] = [
    ['Version', __APP_VERSION__],
    ['Commit', __APP_COMMIT__],
    ['Built', isNaN(built.getTime()) ? __APP_BUILT__ : built.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })],
    ['Runs on', feedbackPlatform()],
    ['App', shell() ? 'Lithium app' : 'Web page served by your server'],
    ['Build', import.meta.env.MODE],
  ]
  const link = 'text-primary underline underline-offset-2'

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-xl bg-surface p-6 sm:p-8">
        <img src={logo} alt="" className="mb-4 size-16" />
        <h1 className="text-xl font-semibold">Lithium {__APP_VERSION__}</h1>
        <p className="mt-1 text-muted-foreground">Beta · your media, your server.</p>
        {canShare() && (
          <div className="mt-5 flex flex-wrap gap-2">
            {canSponsor() && (
              <Button onClick={(e) => openSponsor(e.currentTarget)}>
                <Heart />
                Sponsor Lithium
              </Button>
            )}
            <Button variant="secondary" onClick={(e) => openShare(e.currentTarget)}>
              <Share2 />
              Share Lithium
            </Button>
          </div>
        )}
        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {app.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="font-mono break-all">{value}</dd>
            </div>
          ))}
        </dl>
        <Updates />
        <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <a data-arrival href={`https://lithium.stream/changelog/#v${__APP_VERSION__}`} target="_blank" rel="noopener" className={link}>
            What’s new in {__APP_VERSION__}
          </a>
          <a href={repo} target="_blank" rel="noopener" className={link}>
            Source code
          </a>
          <a href={`${repo}/blob/main/LICENSE`} target="_blank" rel="noopener" className={link}>
            License: Apache 2.0
          </a>
          <a href="https://lithium.stream/privacy/" target="_blank" rel="noopener" className={link}>
            Privacy policy
          </a>
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          The car of the player’s “Night drive” is a modified{' '}
          <a href="https://sketchfab.com/3d-models/duke-69-low-poly-model-46fed79f600c4fc69e060991f9e3e4f9" target="_blank" rel="noopener" className={link}>
            Duke ’69
          </a>{' '}
          by Daniel Zhabotinsky; its city is made of modified buildings from{' '}
          <a href="https://sketchfab.com/3d-models/cyberpunk-city-1-14d2eaa145ee42938e004115871adf6c" target="_blank" rel="noopener" className={link}>
            Cyberpunk City #1
          </a>{' '}
          by born2012, and from{' '}
          <a href="https://sketchfab.com/3d-models/asian-themed-low-poly-night-city-buildings-9f0343aff4814b758dc6e905aba5b5e0" target="_blank" rel="noopener" className={link}>
            Asian Themed Low Poly Night City Buildings
          </a>{' '}
          and{' '}
          <a href="https://sketchfab.com/3d-models/low-poly-night-city-building-skyline-b0035b8713b048bb8ddf311ee67c28c8" target="_blank" rel="noopener" className={link}>
            Low Poly Night City Building Skyline
          </a>{' '}
          by 99.Miles. All are under{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener" className={link}>
            CC BY 4.0
          </a>
          .
        </p>
      </div>
      {servers.length > 0 && (
        <section aria-labelledby="about-servers" className="rounded-xl bg-surface p-6 sm:p-8">
          <h2 id="about-servers" className="font-semibold">
            Your servers
          </h2>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {servers.map((s) => (
              <div key={s.key} className="contents">
                <dt className="text-muted-foreground">{s.name || 'Unnamed server'}</dt>
                <dd className="font-mono break-all">{versions[s.key] ?? '…'}</dd>
              </div>
            ))}
          </dl>
          {servers.filter(isAdminOf).map((s) => (
            <ServerUpdates key={s.key} server={s} named={servers.length > 1} onUpdated={() => setUpdated((n) => n + 1)} />
          ))}
        </section>
      )}
    </div>
  )
}

/**
 * "Check for updates": the desktop app asks its updater, which offers to install in a note and with a button here; any other app or
 * page asks GitHub for the newest release and says where the update comes from.
 */
function Updates() {
  const desktop = desktopUpdate.use()
  const [other, setOther] = useState<DesktopUpdate>({ state: 'idle' })
  const update = isDesktop ? desktop : other
  async function check() {
    if (isDesktop) return void checkDesktopUpdate(true)
    setOther({ state: 'checking' })
    try {
      const latest = await latestVersion()
      setOther(latest && isNewer(latest, __APP_VERSION__) ? { state: 'available', version: latest } : { state: 'current' })
    } catch (e) {
      setOther({ state: 'failed', message: e instanceof Error ? e.message : String(e) })
    }
  }
  // Where a newer version comes from: the desktop app installs it itself (its note), a page served by the
  // server comes with the server, a TV or phone app from where it was installed.
  const from = isDesktop ? '' : shell() ? ' Update this app where you installed it from.' : ' This page comes with your server: it updates when the server does.'
  const status =
    update.state === 'checking' ? 'Checking for updates…'
    : update.state === 'available' ? `Lithium ${update.version} is available.${from}`
    : update.state === 'installing' ? `Installing Lithium ${update.version}… Lithium restarts when it’s done.`
    : update.state === 'current' ? 'Lithium is up to date.'
    : update.state === 'failed' ? `Couldn’t check for updates: ${update.message}`
    : null
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
      <Button variant="secondary" disabled={update.state === 'checking' || update.state === 'installing'} onClick={() => void check()}>
        <RotateCw className={cn(update.state === 'checking' && 'motion-safe:animate-spin')} /> Check for updates
      </Button>
      {isDesktop && (update.state === 'available' || update.state === 'installing') && (
        <Button disabled={update.state === 'installing'} onClick={() => void installDesktopUpdate(update.version)}>
          {update.state === 'installing' ? <Loader2 className="motion-safe:animate-spin" /> : <Download />} Install and restart
        </Button>
      )}
      <p role="status" className={cn('text-sm text-muted-foreground', update.state === 'failed' && 'text-danger')}>
        {status}
        {update.state === 'available' && (
          <>
            {' '}
            <a href={`https://lithium.stream/changelog/#v${update.version}`} target="_blank" rel="noopener" className="text-primary underline underline-offset-2">
              What’s new in {update.version}
            </a>
          </>
        )}
      </p>
    </div>
  )
}

type ServerCheck =
  | { state: 'idle' | 'checking' }
  | { state: 'found'; found: Schemas['ServerUpdate'] }
  | { state: 'waiting'; version: string; playing: Schemas['PlayingNow'][] }
  | { state: 'updating'; version: string; by: 'self' | 'app' }
  | { state: 'updated'; version: string; running: string }
  | { state: 'failed'; message: string }

/** Who an update waits for, by name, with what they watch. */
function Waiting({ version, playing, server, name }: { version: string; playing: Schemas['PlayingNow'][]; server: string; name: string }) {
  return (
    <>
      Lithium {version} installs once nobody is watching:{' '}
      {playing.map((p, i) => (
        <span key={`${p.user_id}-${p.item_id ?? p.title}`}>
          {i > 0 && ', '}
          {p.user} is watching{' '}
          {p.item_id != null ? (
            <Link to={titlePath(server, p.item_id)} className="text-foreground underline underline-offset-2">
              {p.title}
            </Link>
          ) : (
            p.title
          )}
          {p.device && ` on ${p.device}`}
        </span>
      ))}
      . Updating now stops it until {name} is back.
    </>
  )
}

/** How long a server may take to come back on its new version (the Server app checks every minute). */
const UPDATE_WAIT = 5 * 60 * 1000

/**
 * A server's updates, for its owners and admins: "Check for updates", then "Update server" where
 * the server (or the Lithium Server app running it) installs the release itself; otherwise how it updates.
 * While someone watches, the update waits for them; "Update now" doesn't, once the page says who.
 */
function ServerUpdates({ server, named, onUpdated }: { server: ServerEntry; named: boolean; onUpdated: () => void }) {
  const [check, setCheck] = useState<ServerCheck>({ state: 'idle' })
  const name = named ? server.name || 'This server' : 'The server'
  const inSentence = named && server.name ? server.name : name.toLowerCase()
  const client = api(server.key)
  const failed = (e: unknown) => setCheck({ state: 'failed', message: e instanceof Error ? e.message : String(e) })
  /** Bumped by each action, and on leaving: the one before stops looking for the server's return. */
  const run = useRef(0)
  useEffect(() => () => void run.current++, [])

  async function find() {
    run.current++
    setCheck({ state: 'checking' })
    try {
      const found = await unwrap(client.GET('/api/v1/server/update'))
      if (found.latest && found.waiting) return await update(false)
      setCheck({ state: 'found', found })
    } catch (e) {
      failed(e)
    }
  }

  async function update(now: boolean) {
    const mine = ++run.current
    try {
      const boot = (await unwrap(client.GET('/api/v1/health'))).boot
      const started = await unwrap(client.POST('/api/v1/server/update', { params: { query: { now } } }))
      if (mine !== run.current) return
      const waits = started.state === 'waiting'
      setCheck(waits ? { state: 'waiting', version: started.version, playing: started.playing } : { state: 'updating', version: started.version, by: started.state === 'requested' ? 'app' : 'self' })
      // Back once it answers from a new process: soon, or whenever they've finished watching.
      const until = waits ? Infinity : Date.now() + UPDATE_WAIT
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2000))
        if (mine !== run.current) return
        const health = await unwrap(client.GET('/api/v1/health')).catch(() => null)
        if (mine === run.current && health && health.boot !== boot) {
          setCheck({ state: 'updated', version: started.version, running: health.version })
          onUpdated()
          return
        }
      }
      failed(new Error(`${name} didn’t come back on ${started.version} yet. Check it’s running.`))
    } catch (e) {
      failed(e)
    }
  }

  const found = check.state === 'found' ? check.found : null
  const latest = found?.latest
  const how: Record<string, string> = {
    desktop: ' It updates with the Lithium app on that computer.',
    docker: ' It runs in Docker: pull the new image and recreate the container.',
    manual: ' Download it from Lithium’s releases.',
  }
  const status =
    check.state === 'checking' ? 'Checking for updates…'
    : check.state === 'failed' ? `Couldn’t update: ${check.message}`
    : check.state === 'waiting' ? <Waiting version={check.version} playing={check.playing} server={server.key} name={inSentence} />
    : check.state === 'updating' ? (check.by === 'app' ? `The Lithium Server app is installing ${check.version}; ${inSentence} starts again in a moment…` : `Installing ${check.version}; ${inSentence} starts again in a moment…`)
    : check.state === 'updated' ? (check.running === check.version ? `${name} is updated to ${check.version}.` : `${name} started again on ${check.running}, not ${check.version}: check its log.`)
    : found && !latest ? `${name} is up to date (${found.version}).`
    : found && latest ? `Lithium ${latest} is available for ${inSentence} (${found.version} now).${how[found.how] ?? ''}`
    : null
  const canInstall = !!latest && (found?.how === 'self' || found?.how === 'server-app')
  const working = check.state === 'checking' || check.state === 'updating'
  return (
    <div role="group" aria-label={`${server.name || 'Server'} updates`} className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
      <Button variant="secondary" disabled={working} onClick={() => void find()}>
        <RotateCw className={cn(check.state === 'checking' && 'motion-safe:animate-spin')} /> Check for server updates
      </Button>
      {(canInstall || check.state === 'waiting') && (
        <Button onClick={() => void update(check.state === 'waiting')}>
          <Server /> {check.state === 'waiting' ? 'Update now' : 'Update server'}
        </Button>
      )}
      <p role="status" className={cn('text-sm text-muted-foreground', check.state === 'failed' && 'text-danger')}>
        {status}
        {latest && check.state === 'found' && (
          <>
            {' '}
            <a href={`https://lithium.stream/changelog/#v${latest}`} target="_blank" rel="noopener" className="text-primary underline underline-offset-2">
              What’s new in {latest}
            </a>
          </>
        )}
      </p>
    </div>
  )
}
