import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/servers'

/** "Monitored" on a matched movie, show or artist, for its server's admins: new episodes and better quality are searched; an artist's new albums join Wanted. */
export default function MonitorSwitch({ server, id, kind }: { server: string; id: number; kind: string }) {
  const [on, setOn] = useState<boolean | null>(null)
  const path = { params: { path: { id } } }

  useEffect(() => {
    setOn(null)
    unwrap(api(server).GET('/api/v1/items/{id}/monitoring', path))
      .then((m) => setOn(m.monitored))
      .catch(() => setOn(null))
    // Reads again for another title only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, id])

  async function change(monitored: boolean) {
    setOn(monitored)
    try {
      setOn((await unwrap(api(server).PUT('/api/v1/items/{id}/monitoring', { ...path, body: { monitored } }))).monitored)
    } catch (e) {
      setOn(!monitored)
      toast.error((e as Error).message)
    }
  }

  if (on === null) return null
  const hint = { show: 'New episodes and better quality are searched.', artist: 'New albums join Wanted.' }[kind] ?? 'Better quality is searched.'
  return (
    <label className="flex cursor-pointer items-center gap-3 self-start text-sm">
      <Switch checked={on} onCheckedChange={(v) => void change(v)} aria-labelledby={`monitored-${id}`} aria-describedby={`monitored-hint-${id}`} />
      <span id={`monitored-${id}`} className="font-medium">
        Monitored
      </span>
      <span id={`monitored-hint-${id}`} className="text-muted-foreground">
        {hint}
      </span>
    </label>
  )
}
