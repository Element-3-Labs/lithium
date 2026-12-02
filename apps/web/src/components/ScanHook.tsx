import { unwrap } from '@lithium/core'
import { Copy, Link2, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { useServerKey } from '@/lib/serverPaths'
import { servers } from '@/lib/servers'

/** The scan webhook's URL for a token, on this server's address. */
export function hookUrl(base: string, token: string) {
  return `${base.replace(/\/+$/, '')}/api/v1/hooks/scan?token=${encodeURIComponent(token)}`
}

/**
 * "Update from other apps": the webhook other apps (Sonarr, Radarr, Lidarr, a NAS script) call to
 * tell Lithium a library changed. The token is shown once, when made.
 */
export default function ScanHook() {
  const key = useServerKey()
  const base = servers.use().find((s) => s.key === key)?.url || location.origin
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/scan-hook'))
      .then((hook) => setEnabled(hook.enabled))
      .catch(() => setEnabled(false))
  }, [key])

  async function create() {
    try {
      const made = await unwrap(api().POST('/api/v1/settings/scan-hook'))
      setToken(made.token)
      setEnabled(true)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  async function turnOff() {
    try {
      await unwrap(api().DELETE('/api/v1/settings/scan-hook'))
      setToken(null)
      setEnabled(false)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const url = token ? hookUrl(base, token) : null

  return (
    <section aria-labelledby="scan-hook" className="flex max-w-3xl flex-col gap-4 rounded-xl bg-surface p-6">
      <div>
        <h2 id="scan-hook" className="text-lg font-semibold">
          Update from other apps
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Lithium updates libraries when files change, when a download finishes and when you press Scan now. Other apps can also tell it, through a webhook URL.
        </p>
      </div>
      {enabled === null ? null : url ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">Copy it now: it’s shown only once. Anyone with it can ask Lithium to look at your libraries.</p>
          <div className="flex gap-2">
            <Input ref={field} readOnly value={url} aria-label="Webhook URL" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="secondary" onClick={() => void copyText(url, field.current).then((ok) => !ok && toast('Press Ctrl+C (or ⌘C) to copy it.'))}>
              <Copy /> Copy
            </Button>
          </div>
          <Examples url={url} />
        </div>
      ) : enabled ? (
        <p className="text-sm text-muted-foreground">A webhook URL is set. Make a new one to see it again; the old one then stops working.</p>
      ) : null}
      {enabled !== null && (
        <div className="flex flex-wrap gap-2">
          <Button variant={enabled ? 'secondary' : 'default'} onClick={() => void create()}>
            {enabled ? <RefreshCw /> : <Link2 />} {enabled ? 'Make a new URL' : 'Create webhook URL'}
          </Button>
          {enabled && (
            <Button variant="ghost" onClick={() => void turnOff()}>
              <X /> Turn off
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

/** How to call it from Sonarr/Radarr/Lidarr and from a script. */
function Examples({ url }: { url: string }) {
  return (
    <div className="flex flex-col gap-2 text-sm text-muted-foreground">
      <p>
        <span className="font-medium text-foreground">Sonarr, Radarr, Lidarr:</span> Settings → Connect → + → Webhook, on Import and Upgrade, method POST, this URL.
      </p>
      <p>
        <span className="font-medium text-foreground">A script</span> (one folder, or everything without <code>path</code>):
      </p>
      <pre className="overflow-x-auto rounded-md bg-background p-3 font-mono text-xs text-foreground">{`curl -X POST "${url}&path=/media/Movies/Dune%20(2021)"`}</pre>
    </div>
  )
}
