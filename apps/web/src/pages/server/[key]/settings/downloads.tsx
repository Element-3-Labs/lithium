import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import FolderPicker from '@/components/FolderPicker'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import TemplateField from '@/components/TemplateField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useAdvanced } from '@/lib/session'

export default function Page() {
  useTitle('Download settings · Lithium')
  const [advanced] = useAdvanced()
  const [form, setForm] = useState({ folder: '', port: 6881, interface: '', seed_ratio: 1, seed_minutes: 0, movie_template: '', episode_template: '', track_template: '' })
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  function chooseFolder(path: string) {
    set({ folder: path })
    setPicking(false)
  }

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/downloads')).then((s) => setForm((f) => ({ ...f, ...s, interface: s.interface ?? '' })))
  }, [])

  async function save() {
    setError('')
    try {
      await unwrap(api().PUT('/api/v1/settings/downloads', { body: { ...form } }))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <ServerSettingsLayout title="Downloads" description="Where the built-in torrent client saves files, and how long it keeps sharing them.">
      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="downloads-folder">Downloads folder</Label>
          <div className="flex gap-2">
            <Input id="downloads-folder" value={form.folder} onChange={(e) => set({ folder: e.target.value })} required spellCheck={false} className="h-11 min-w-0 flex-1 font-mono text-sm" />
            <Button type="button" variant="outline" className="h-11" aria-expanded={picking} onClick={() => setPicking(!picking)}>
              {picking ? 'Close' : 'Browse…'}
            </Button>
          </div>
          {picking && <FolderPicker start={form.folder} onChoose={chooseFolder} />}
          <p className="text-sm text-muted-foreground">A folder on the server. Finished downloads are imported into your libraries from here.</p>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">Keep sharing after a download finishes</legend>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex items-center gap-2">
              Until shared{' '}
              <Input
                value={form.seed_ratio}
                onChange={(e) => set({ seed_ratio: Number(e.target.value) })}
                type="number"
                min="0"
                max="100"
                step="0.1"
                className="h-10 w-24"
                aria-label="Share ratio"
              />{' '}
              times its size
            </label>
            <label className="flex items-center gap-2">
              or for <Input value={form.seed_minutes} onChange={(e) => set({ seed_minutes: Number(e.target.value) })} type="number" min="0" className="h-10 w-24" aria-label="Minutes" /> minutes
            </label>
          </div>
          <p className="text-sm text-muted-foreground">0 means no limit. Private trackers often expect you to keep sharing.</p>
        </fieldset>
        {advanced && (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor="downloads-port">Listening port</Label>
              <Input id="downloads-port" value={form.port} onChange={(e) => set({ port: Number(e.target.value) })} type="number" min="1024" max="65535" className="h-11 w-32" />
            </div>
            <fieldset className="flex flex-col gap-4">
              <legend className="mb-2 text-sm font-medium">Naming, in libraries that rename downloads</legend>
              <p className="-mt-2 text-sm text-muted-foreground">
                Each pattern is a path inside the folder of the library a download goes to: <span className="font-mono">/</span> starts a folder, and the file keeps its
                extension. In a library at <span className="font-mono">/media/Movies</span>, <span className="font-mono">{'{movie.title} ({movie.year})/{movie.title}'}</span> saves{' '}
                <span className="font-mono">/media/Movies/Dune (2021)/Dune.mkv</span>.
              </p>
              <TemplateField id="movie-template" value={form.movie_template} onChange={(v) => set({ movie_template: v })} label="Movies" kind="movie" />
              <TemplateField id="episode-template" value={form.episode_template} onChange={(v) => set({ episode_template: v })} label="Episodes" kind="show" />
              <TemplateField id="track-template" value={form.track_template} onChange={(v) => set({ track_template: v })} label="Tracks" kind="album" />
            </fieldset>
            <div className="flex flex-col gap-2">
              <Label htmlFor="downloads-interface">Only download through this network interface</Label>
              <Input id="downloads-interface" value={form.interface} onChange={(e) => set({ interface: e.target.value })} placeholder="utun4, wg0…" spellCheck={false} className="h-11 w-48" />
              <p className="text-sm text-muted-foreground">For a VPN. If the interface disappears, downloads stop instead of using your regular connection.</p>
            </div>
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
