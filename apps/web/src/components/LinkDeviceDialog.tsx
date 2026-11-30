import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { addressOf, mintBundle } from '@/lib/link'
import { api, useServers } from '@/lib/servers'

/** "123 456": easier to read out and type on a remote. */
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

/**
 * Hands this device's servers to another device: each chosen server gives that device its own
 * sign-in, and one of them holds the bundle under a code for 10 minutes.
 */
export default function LinkDeviceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const servers = useServers()
  const [chosen, setChosen] = useState<string[]>([])
  const [link, setLink] = useState<{ code: string; address: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setChosen(servers.map((s) => s.key))
    setLink(null)
    setError('')
    // Fresh choices each time the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function create() {
    setBusy(true)
    setError('')
    try {
      const picked = servers.filter((s) => chosen.includes(s.key))
      // Each server signs the other device in on its own, so either device can be signed out alone.
      const bundle = await mintBundle(picked)
      let lastError: unknown
      for (const holder of picked) {
        try {
          const { code } = await unwrap(api(holder.key).POST('/api/v1/links', { body: { servers: bundle } }))
          setLink({ code, address: addressOf(holder) })
          return
        } catch (e) {
          lastError = e
        }
      }
      throw lastError
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const local = link && /^https?:\/\/(localhost|127\.|\[::1\])/.test(link.address)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Link a device</DialogTitle>
          <DialogDescription>
            {link
              ? 'On the other device, open Lithium and choose “From another device”. Then enter:'
              : 'Give another device your servers, without signing in on it. It gets its own sign-in on each server, which you can remove later in Devices.'}
          </DialogDescription>
        </DialogHeader>

        {link ? (
          <div className="flex flex-col gap-5">
            <div className="rounded-lg bg-surface-raised p-5">
              <p className="text-sm text-muted-foreground">Server address</p>
              <p className="mt-1 text-lg font-medium break-all">{link.address.replace(/^https?:\/\//, '')}</p>
              <p className="mt-4 text-sm text-muted-foreground">Code</p>
              <p className="mt-1 font-mono text-4xl font-semibold tracking-[0.2em]" aria-label={`Code ${link.code.split('').join(' ')}`}>
                {spaced(link.code)}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">The code works once, for 10 minutes.</p>
            {local && (
              <p className="text-sm text-warning" role="alert">
                This address only works on this computer. Open Lithium with the computer’s network address (like 192.168.1.20) to link another device.
              </p>
            )}
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {servers.map((server) => (
              <li key={server.key}>
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-surface px-5 py-3">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{server.name || 'Lithium server'}</span>
                    <span className="block truncate text-sm text-muted-foreground">{addressOf(server).replace(/^https?:\/\//, '')}</span>
                  </span>
                  <Switch
                    checked={chosen.includes(server.key)}
                    onCheckedChange={(on) => setChosen((list) => (on ? [...list, server.key] : list.filter((k) => k !== server.key)))}
                    aria-label={`Send ${server.name || 'this server'}`}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          {link ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <Button onClick={() => void create()} disabled={busy || chosen.length === 0}>
              {busy ? 'Preparing…' : 'Show a code'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
