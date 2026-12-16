import type { Schemas } from '@lithium/api-client'
import { formatBytes, unwrap } from '@lithium/core'
import { FolderCog, Gauge } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { jobOff } from '@/lib/jobs'
import { Link } from '@/lib/nav'
import { titlePath } from '@/lib/requests'
import { serverPath, useServerKey } from '@/lib/serverPaths'

type Version = Schemas['OptimizedVersion']

const TARGET: Record<Schemas['Target'], string> = { phone: 'For phones', tv: 'For TVs' }

function state(v: Version): string {
  switch (v.status) {
    case 'making':
      return v.progress != null ? `Making, ${Math.round(v.progress * 100)}%` : 'Making'
    case 'waiting':
      return 'Waiting'
    case 'ready':
      return v.size != null ? `Ready · ${formatBytes(v.size)}` : 'Ready'
    case 'not_needed':
      return 'Not needed: the file already plays everywhere'
    default:
      return `Failed${v.error ? `: ${v.error}` : ''}`
  }
}

export default function Page() {
  useTitle('Optimized versions · Lithium')
  const key = useServerKey()
  const [data, setData] = useState<Schemas['OptimizedVersions'] | null>(null)
  const load = useCallback(() => void unwrap(api().GET('/api/v1/optimized')).then(setData), [])
  useEffect(load, [load])
  const [off, setOff] = useState(false)
  useEffect(() => void jobOff(key, 'optimize').then(setOff), [key])
  const busy = data?.versions.some((v) => v.status === 'making' || v.status === 'waiting')
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(load, 3000)
    return () => clearInterval(timer)
  }, [busy, load])

  async function keep(library: number, optimize: Schemas['Target'] | null) {
    try {
      await unwrap(api().PUT('/api/v1/optimized/libraries/{id}', { params: { path: { id: library } }, body: { optimize } }))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function remove(v: Version) {
    try {
      await unwrap(api().DELETE('/api/v1/optimized/{id}', { params: { path: { id: v.id } } }))
      toast.success(`Removed the version of ${v.title}`)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const ready = data?.versions.filter((v) => v.status === 'ready') ?? []
  const space = ready.reduce((sum, v) => sum + (v.size ?? 0), 0)

  return (
    <ServerSettingsLayout title="Optimized versions" description="Copies made ahead of time for phones (720p) or TVs (1080p), so watching away from home or on a small device never waits for the server to convert." cards>
      {off && (
        <p role="status" className="mb-6 rounded-xl bg-surface p-5">
          Making optimized versions is turned off: nothing new is made until it’s{' '}
          <Link to={serverPath(key, '/jobs')} className="text-primary underline underline-offset-4">
            turned on in Jobs
          </Link>
          .
        </p>
      )}
      <CardGrid>
        <SettingsSection icon={FolderCog} title="Libraries" status={!data ? 'Loading…' : `${data.libraries.filter((l) => l.optimize).length} kept optimized`} defaultOpen>
          <p className="text-muted-foreground">Every movie and episode of a library kept optimized gets its version, new ones as they arrive. One title at a time: open its menu and pick Optimize.</p>
          <ul className="mt-4 flex flex-col gap-3">
            {data?.libraries.map((l, i) => (
              <li key={l.id} className="flex items-center justify-between gap-4">
                <span className="font-medium">{l.name}</span>
                <Select value={l.optimize ?? 'off'} onValueChange={(v) => void keep(l.id, v === 'off' ? null : (v as Schemas['Target']))}>
                  <SelectTrigger className="min-w-44 data-[size=default]:h-11" aria-label={`Optimize ${l.name}`} data-arrival={i === 0 || undefined}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">Not optimized</SelectItem>
                    <SelectItem value="phone">For phones</SelectItem>
                    <SelectItem value="tv">For TVs</SelectItem>
                  </SelectContent>
                </Select>
              </li>
            ))}
            {data && data.libraries.length === 0 && <li className="text-muted-foreground">No movie or show library yet.</li>}
          </ul>
        </SettingsSection>

        <SettingsSection icon={Gauge} title="Versions" status={!data ? 'Loading…' : data.versions.length === 0 ? 'None yet' : `${ready.length} ready · ${formatBytes(space)}`} defaultOpen>
          {data?.versions.length === 0 && <p className="text-muted-foreground">None yet. They’re made in the background, paused while something plays.</p>}
          <ul className="flex flex-col divide-y divide-border">
            {data?.versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <Link to={titlePath(key, v.item_id)} className="font-medium hover:underline">
                    {v.title}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {TARGET[v.target]} · {state(v)}
                  </p>
                </div>
                {v.status !== 'making' && (
                  <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => void remove(v)} aria-label={`Remove the version of ${v.title} ${TARGET[v.target].toLowerCase()}`}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </SettingsSection>
      </CardGrid>
    </ServerSettingsLayout>
  )
}
