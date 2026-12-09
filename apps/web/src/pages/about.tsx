import { useEffect, useState } from 'react'
import { Heart, Share2 } from 'lucide-react'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { useTitle } from '@/lib/head'
import { shell } from '@/lib/connection'
import { feedbackPlatform, serverDiagnostics } from '@/lib/feedback'
import { useServers } from '@/lib/servers'
import { openShare } from '@/lib/shareLithium'
import { canSponsor, openSponsor } from '@/lib/sponsor'

const repo = 'https://github.com/Element-3-Labs/lithium'

/** What this app is: its version and build, where it runs, and the version of each signed-in server. */
export default function Page() {
  useTitle('About · Lithium')
  const servers = useServers().filter((s) => s.user)
  const [versions, setVersions] = useState<Record<string, string>>({})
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
  }, [keys])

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
        {canSponsor() && (
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={(e) => openSponsor(e.currentTarget)}>
              <Heart />
              Sponsor Lithium
            </Button>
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
        </section>
      )}
    </div>
  )
}
