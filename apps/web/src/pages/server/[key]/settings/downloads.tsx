import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import FolderPicker from '@/components/FolderPicker'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import TemplateField from '@/components/TemplateField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useAdvanced } from '@/lib/session'
import { cn } from '@/lib/utils'

/** Ways to keep sharing a finished download; 0 is no limit, so both at 0 shares for good. */
const SHARING = [
  { label: 'Until shared once', ratio: 1, minutes: 0 },
  { label: 'For a day', ratio: 0, minutes: 1440 },
  { label: 'Always', ratio: 0, minutes: 0 },
]

const section = 'flex flex-col gap-3'
const heading = 'font-medium'
const help = 'text-sm text-muted-foreground'

export default function Page() {
  useTitle('Download settings · Lithium')
  const [advanced] = useAdvanced()
  const [form, setForm] = useState({ folder: '', port: 6881, interface: '', seed_ratio: 1, seed_minutes: 0, speed_limited: false, download_limit: 2048, upload_limit: 512, max_active: 3, movie_template: '', episode_template: '', track_template: '' })
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const [custom, setCustom] = useState(false)
  const [port, setPort] = useState<Schemas['PortStatus'] | null>(null)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const preset = custom ? undefined : SHARING.find((s) => s.ratio === form.seed_ratio && s.minutes === form.seed_minutes)

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/downloads')).then((s) => {
      setForm((f) => ({ ...f, ...s, interface: s.interface ?? '' }))
      setCustom(!SHARING.some((p) => p.ratio === s.seed_ratio && p.minutes === s.seed_minutes))
    })
    void unwrap(api().GET('/api/v1/downloads')).then((d) => setPort(d.port))
  }, [])

  async function save() {
    setError('')
    try {
      await unwrap(api().PUT('/api/v1/settings/downloads', { body: { ...form } }))
      toast.success('Download settings saved')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const pill = (on: boolean) => cn('rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground', on && 'bg-surface-raised font-medium text-foreground')

  return (
    <ServerSettingsLayout title="Downloads" description="Where downloads go, and how long they keep sharing once finished.">
      <form
        className="flex flex-col gap-8"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className={section}>
          <Label htmlFor="downloads-folder" className={heading}>
            Save downloads to
          </Label>
          <div className="flex gap-2">
            <Input id="downloads-folder" value={form.folder} onChange={(e) => set({ folder: e.target.value })} required spellCheck={false} className="h-11 min-w-0 flex-1 font-mono text-sm" />
            <Button type="button" variant="outline" className="h-11" aria-expanded={picking} onClick={() => setPicking(!picking)}>
              {picking ? 'Close' : 'Browse…'}
            </Button>
          </div>
          {picking && (
            <FolderPicker
              start={form.folder}
              onChoose={(path) => {
                set({ folder: path })
                setPicking(false)
              }}
            />
          )}
          <p className={help}>A folder on the server. Lithium moves finished downloads from here into your libraries.</p>
        </div>

        <div className={section}>
          <h3 id="sharing" className={heading}>
            Keep sharing after a download finishes
          </h3>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="sharing">
            {SHARING.map((s) => (
              <button
                key={s.label}
                type="button"
                role="radio"
                aria-checked={preset === s}
                className={pill(preset === s)}
                onClick={() => {
                  setCustom(false)
                  set({ seed_ratio: s.ratio, seed_minutes: s.minutes })
                }}
              >
                {s.label}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={!preset} className={pill(!preset)} onClick={() => setCustom(true)}>
              Custom
            </button>
          </div>
          {!preset && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <label className="flex items-center gap-2">
                Until shared
                <Input
                  value={form.seed_ratio}
                  onChange={(e) => set({ seed_ratio: Number(e.target.value) })}
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  className="h-10 w-24"
                  aria-label="Share ratio"
                />
                times its size
              </label>
              <label className="flex items-center gap-2">
                or for
                <Input value={form.seed_minutes} onChange={(e) => set({ seed_minutes: Number(e.target.value) })} type="number" min="0" className="h-10 w-24" aria-label="Minutes" />
                minutes
              </label>
            </div>
          )}
          <p className={help}>{!preset ? '0 means no limit. ' : ''}Sharing back is what keeps torrents alive. Private trackers often ask for more.</p>
        </div>

        <div className={section}>
          <Label htmlFor="downloads-active" className={heading}>
            Downloads at once
          </Label>
          <Input id="downloads-active" value={form.max_active} onChange={(e) => set({ max_active: Number(e.target.value) })} type="number" min="0" max="100" className="h-11 w-24" aria-describedby="downloads-active-help" />
          <p id="downloads-active-help" className={help}>
            The others wait their turn, in the order of the Downloads page. 0 runs them all at once.
          </p>
        </div>

        <fieldset className={section}>
          <legend className={cn(heading, 'mb-1')}>Speed limits</legend>
          <label className="flex cursor-pointer items-center gap-3">
            <Switch checked={form.speed_limited} onCheckedChange={(on) => set({ speed_limited: on })} />
            Limit speed
          </label>
          <div className="flex flex-wrap gap-6">
            <div className="flex flex-col gap-2">
              <Label htmlFor="downloads-down">Download, KB/s</Label>
              <Input id="downloads-down" value={form.download_limit} onChange={(e) => set({ download_limit: Number(e.target.value) })} type="number" min="0" className="h-11 w-32" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="downloads-up">Upload, KB/s</Label>
              <Input id="downloads-up" value={form.upload_limit} onChange={(e) => set({ upload_limit: Number(e.target.value) })} type="number" min="0" className="h-11 w-32" />
            </div>
          </div>
          <p className={help}>Applied while “Limit speed” is on, here or on the Downloads page. 0 means no limit.</p>
        </fieldset>

        {advanced && (
          <>
            <fieldset className={section}>
              <legend className={cn(heading, 'mb-1')}>File names</legend>
              <p className={help}>In libraries that rename downloads, where each file goes. A pattern is a path inside the library’s own folder, and the file keeps its extension.</p>
              <TemplateField id="movie-template" value={form.movie_template} onChange={(v) => set({ movie_template: v })} label="Movies" kind="movie" />
              <TemplateField id="episode-template" value={form.episode_template} onChange={(v) => set({ episode_template: v })} label="Episodes" kind="show" />
              <TemplateField id="track-template" value={form.track_template} onChange={(v) => set({ track_template: v })} label="Tracks" kind="album" />
            </fieldset>

            <fieldset className={section}>
              <legend className={cn(heading, 'mb-1')}>Connection</legend>
              <div className="flex flex-wrap gap-6">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="downloads-port">Listening port</Label>
                  <Input id="downloads-port" value={form.port} onChange={(e) => set({ port: Number(e.target.value) })} type="number" min="1024" max="65535" className="h-11 w-32" />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="downloads-interface">VPN network interface</Label>
                  <Input id="downloads-interface" value={form.interface} onChange={(e) => set({ interface: e.target.value })} placeholder="utun4, wg0…" spellCheck={false} className="h-11 w-48" aria-describedby="downloads-interface-help" />
                </div>
              </div>
              <p id="downloads-interface-help" className={help}>
                With an interface, downloads go only through it, and stop if it disappears instead of using your regular connection.
              </p>
              {port && (
                <p className={cn(help, port.state === 'open' && 'text-success')} role="status">
                  {port.state === 'open'
                    ? `Your router forwards port ${port.port}${port.external_ip ? ` (public address ${port.external_ip})` : ''}: other peers can reach this server.`
                    : port.state === 'refused'
                      ? `Your router refused to open port ${port.port}${port.detail ? ` (${port.detail})` : ''}. Downloads still work, more slowly; forward it by hand in your router, or turn on UPnP there.`
                      : port.state === 'no_router'
                        ? `No router answered to open port ${port.port}. Downloads still work, more slowly; forward it by hand if your router has no UPnP.`
                        : port.state === 'checking'
                          ? `Asking your router to open port ${port.port}…`
                          : `Port ${port.port} isn't opened on the router.`}
                </p>
              )}
            </fieldset>
          </>
        )}

        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" className="self-start">
          Save
        </Button>
      </form>
    </ServerSettingsLayout>
  )
}
