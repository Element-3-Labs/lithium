import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { mintBundle, revokeBundle } from '@/lib/link'
import { nearby, type NearbyRequest } from '@/lib/nearby'
import { useServers } from '@/lib/servers'

/** How long a request waits on the other device (nearby.rs, NearbyPlugin.java). */
const EXPIRES_MS = 120_000

/**
 * Desktop and Android apps: tells nearby devices which servers this one has (names only), and asks
 * the person before handing them to a device that requests them. Expired requests close by themselves.
 */
export default function NearbyPrompt() {
  const servers = useServers()
  const [queue, setQueue] = useState<(NearbyRequest & { until: number })[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = queue[0]

  // What nearby devices see: the names of the servers this device is signed in to.
  const names = servers.map((s) => s.name || 'Lithium server').join('\n')
  useEffect(() => {
    void nearby?.setOffer(names ? names.split('\n') : []).catch(() => {})
  }, [names])

  useEffect(() => {
    if (!nearby) return
    const drop = (id: number) => setQueue((list) => list.filter((r) => r.id !== id))
    const stops: (() => void)[] = []
    let live = true
    for (const subscribe of [
      () => nearby!.onRequest((incoming) => setQueue((list) => [...list, { ...incoming, until: Date.now() + EXPIRES_MS }])),
      () => nearby!.onExpired(drop),
    ]) {
      void subscribe().then((stop) => (live ? stops.push(stop) : stop()))
    }
    return () => {
      live = false
      stops.forEach((stop) => stop())
    }
  }, [])

  // Also closes on time, in case the expiry event is missed.
  useEffect(() => {
    if (!request) return
    const timer = setTimeout(() => setQueue((list) => list.filter((r) => r.id !== request.id)), Math.max(0, request.until - Date.now()))
    return () => clearTimeout(timer)
  }, [request])

  useEffect(() => setError(''), [request?.id])

  if (!nearby || !request) return null

  async function answer(accept: boolean) {
    if (!request || !nearby) return
    setBusy(true)
    setError('')
    try {
      // The requesting device gets its own sign-in on each server, named after it.
      const bundle = accept ? await mintBundle(servers, request.device) : null
      const delivered = await nearby.answer(request.id, bundle ? { servers: bundle } : null)
      if (!delivered && bundle) {
        await revokeBundle(bundle)
        toast.error(`${request.device}’s request expired. Ask again from that device.`)
      }
      setQueue((list) => list.filter((r) => r.id !== request.id))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && void answer(false)}>
      <DialogContent className="p-8 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl">{request.device} wants your servers</DialogTitle>
          <DialogDescription>Send only if {request.device} shows the same code. It gets its own sign-in on each server, which you can remove later in Devices.</DialogDescription>
        </DialogHeader>
        <p className="py-2 text-center font-mono text-5xl font-semibold tracking-[0.3em]" aria-label={`Code ${request.code.split('').join(' ')}`}>
          {request.code}
        </p>
        <p className="text-sm text-muted-foreground">{servers.map((s) => s.name || 'Lithium server').join(', ')}</p>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => void answer(false)} disabled={busy}>
            Decline
          </Button>
          <Button onClick={() => void answer(true)} disabled={busy || servers.length === 0} autoFocus>
            {busy ? 'Sending…' : 'Send my servers'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
