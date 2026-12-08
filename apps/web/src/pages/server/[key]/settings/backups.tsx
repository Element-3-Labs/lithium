import type { Schemas } from '@lithium/api-client'
import { formatBytes, plural, timeAgo, unwrap } from '@lithium/core'
import { Archive, CalendarClock, DatabaseBackup, FolderOpen, KeyRound, ListChecks } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import FolderPicker from '@/components/FolderPicker'
import RestoreDialog from '@/components/RestoreDialog'
import SecretField from '@/components/SecretField'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { type Parts, WEEKDAYS, backupDate, partBytes, scheduleText, whenText, whereText } from '@/lib/backups'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { saveLink } from '@/lib/mediaDownloads'
import { useServerKey } from '@/lib/serverPaths'
import { useAdvanced, useSession } from '@/lib/session'

type State = Schemas['BackupState']
type Settings = Schemas['BackupSettings']
type Destination = Schemas['BackupDestination']

const KINDS = [
  { value: 'folder', label: 'A folder or network share' },
  { value: 's3', label: 'S3-compatible storage' },
  { value: 'webdav', label: 'WebDAV' },
  { value: 'sftp', label: 'SFTP' },
]

/** A new destination of `kind`, empty. */
function blank(kind: Destination['kind'], defaultFolder: string): Destination {
  switch (kind) {
    case 's3':
      return { kind, endpoint: '', region: '', bucket: '', prefix: '', key_id: '' }
    case 'webdav':
      return { kind, url: '', user: '' }
    case 'sftp':
      return { kind, host: '', port: 22, user: '', path: '', host_key: null }
    default:
      return { kind: 'folder', path: defaultFolder }
  }
}

/** The destination with its typed fields trimmed. */
const trimmed = (d: Destination): Destination => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as Destination

const ALWAYS = ['Accounts, sign-ins and settings', 'Libraries and what Lithium knows about each title', 'Playlists, requests, the wanted list and download history', 'The server’s identity and the key to its saved passwords']
const PARTS: { key: keyof Parts; label: string; help: string }[] = [
  { key: 'history', label: 'Watch history', help: 'What each person watched, their progress and ratings.' },
  { key: 'subtitles', label: 'Downloaded subtitles', help: 'Small, and you may not find them again.' },
  { key: 'torrents', label: 'Torrent progress', help: 'Without it, downloads in progress check their files from the start.' },
  { key: 'artwork', label: 'Artwork', help: 'Posters and backgrounds. Left out, they download again.' },
  { key: 'thumbnails', label: 'Preview pictures', help: 'The pictures over the progress bar. Left out, they are made again.' },
]
const EVERY = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'off', label: 'Only when I ask' },
]
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))
const DAYS = WEEKDAYS.map((label, i) => ({ value: String(i), label }))
const help = 'text-sm text-muted-foreground'
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default function Page() {
  useTitle('Backups · Lithium')
  const { isAdmin } = useSession()
  return isAdmin ? (
    <Backups />
  ) : (
    <ServerSettingsLayout title="Backups" description="Backups hold everything on this server but your media.">
      <p className={help}>Only the people who manage this server can see and restore its backups.</p>
    </ServerSettingsLayout>
  )
}

function Backups() {
  const server = useServerKey()
  const [advanced] = useAdvanced()
  const [state, setState] = useState<State | null>(null)
  const [draft, setDraft] = useState<Settings | null>(null)
  const [files, setFiles] = useState<Schemas['BackupFile'][] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [secret, setSecret] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<{ name?: string } | null>(null)

  const loadList = useCallback(() => {
    unwrap(api().GET('/api/v1/server/backups'))
      .then((list) => {
        setFiles(list)
        setListError(null)
      })
      .catch((e: Error) => setListError(e.message))
  }, [])
  const load = useCallback(() => {
    void unwrap(api().GET('/api/v1/server/backups/settings')).then((s) => {
      setState(s)
      setDraft((d) => d ?? s.settings)
    })
    loadList()
  }, [loadList])
  useEffect(load, [load])
  // A backup runs as a job: reload when jobs change while one runs.
  useEvents((event) => {
    if (event.server === server && event.type === 'activity' && state?.running) load()
  })

  if (!state || !draft) return <ServerSettingsLayout title="Backups" description="Everything on this server but your media, in one file." cards />

  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch })
  const dest = draft.destination
  const setDest = (destination: Destination) => set({ destination })
  const ready = dest.kind === 'folder' ? !!dest.path.trim() : dest.kind === 's3' ? !!(dest.endpoint && dest.bucket && dest.key_id) : dest.kind === 'webdav' ? !!dest.url : !!(dest.host && dest.user && dest.path)
  /** The destination's secret is saved for this kind. */
  const secretSaved = state.has_secret && dest.kind === state.settings.destination.kind

  const field = (id: string, label: string, value: string, onChange: (v: string) => void, placeholder: string, optional = false) => (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label} {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
      </label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} required={!optional} autoComplete="off" className="max-w-md" />
    </div>
  )
  const secretField = (label: string, optional = false) => (
    <div className="flex flex-col gap-2">
      <label htmlFor="backup-secret" className="text-sm font-medium">
        {label} {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
      </label>
      <SecretField id="backup-secret" value={secret} onChange={setSecret} saved={secretSaved} what={label} className="max-w-md" autoComplete="new-password" />
    </div>
  )

  async function run<T>(what: string, task: () => Promise<T>): Promise<T | undefined> {
    setBusy(what)
    try {
      return await task()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const save = (event?: FormEvent, extra: { password?: string } = {}) => {
    event?.preventDefault()
    return run('save', async () => {
      const body = { settings: { ...draft, destination: trimmed(draft.destination) }, password: password || undefined, secret: secret || undefined, ...extra }
      const saved = await unwrap(api().PUT('/api/v1/server/backups/settings', { body }))
      setState(saved)
      setDraft(saved.settings)
      setPassword('')
      setSecret('')
      toast.success('Saved')
      loadList()
    })
  }

  const backUp = () =>
    run('now', async () => {
      await unwrap(api().POST('/api/v1/server/backups'))
      setState({ ...state, running: true })
      // A small server can finish before the page hears it started: ask once, the events do the rest.
      load()
      toast.success('Backing up', { description: 'It shows on Activity while it runs.' })
    })

  const test = () =>
    run('test', async () => {
      const tested = await unwrap(api().POST('/api/v1/server/backups/test', { body: { destination: trimmed(dest), secret: secret || undefined } }))
      if (dest.kind === 'sftp' && tested.host_key) {
        setDest({ ...dest, host_key: tested.host_key })
        toast.success('Lithium can save backups there', { description: 'Save to keep it.' })
      } else toast.success('Lithium can save backups there')
    })

  const verify = (name: string) =>
    run(`verify:${name}`, async () => {
      const m = await unwrap(api().POST('/api/v1/server/backups/{name}/verify', { params: { path: { name } } }))
      toast.success('This backup is OK', { description: `${m.server_name}, Lithium ${m.server_version}, ${plural(m.files.length, 'file')}` })
    })

  const download = (name: string) =>
    run(`download:${name}`, async () => saveLink(server, await unwrap(api().POST('/api/v1/server/backups/{name}/download', { params: { path: { name } } }))))

  const remove = (name: string) =>
    run(`delete:${name}`, async () => {
      await unwrap(api().DELETE('/api/v1/server/backups/{name}', { params: { path: { name } } }))
      setFiles((all) => all?.filter((f) => f.name !== name) ?? null)
      toast.success('Backup deleted')
    })

  const last = state.last
  const status = state.running
    ? 'Backing up now…'
    : last
      ? last.ok
        ? `Last backup ${timeAgo(last.at)}`
        : `The last backup failed ${timeAgo(last.at)}`
      : 'No backup yet'
  const sameDisk = state.settings.destination.kind === 'folder' && state.settings.destination.path === state.default_folder
  const optional = PARTS.filter((p) => draft.parts[p.key])

  return (
    <ServerSettingsLayout title="Backups" description="Everything on this server but your media, in one file. Restore it here, or on a new computer to move the server there." cards>
      <CardGrid>
        <SettingsSection icon={DatabaseBackup} title="Status" status={status} warning={!!last && !last.ok} defaultOpen>
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Last backup</dt>
              <dd>{last ? `${dateFormat.format(new Date(last.at))}${last.ok && last.size ? `, ${formatBytes(last.size)}` : ''}${last.ok ? '' : ' (failed)'}` : 'None yet'}</dd>
              {last && !last.ok && state.last_ok && (
                <>
                  <dt className="text-muted-foreground">Last that worked</dt>
                  <dd>{dateFormat.format(new Date(state.last_ok))}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Next backup</dt>
              <dd>{state.next ? whenText(state.next) : 'When you ask'}</dd>
            </dl>
            {last && !last.ok && last.error && <p className="text-sm text-danger">{last.error}</p>}
            <Button className="self-start" onClick={() => void backUp()} disabled={state.running || busy === 'now'} data-arrival>
              {state.running ? 'Backing up…' : 'Back up now'}
            </Button>
          </div>
        </SettingsSection>

        <SettingsSection icon={ListChecks} title="What to back up" status={optional.length ? `Everything, with ${optional.map((p) => p.label.toLowerCase()).join(', ')}` : 'Everything but the optional parts'}>
          <form className="flex flex-col gap-5" onSubmit={(e) => void save(e)}>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Always</span>
              <ul className="list-disc pl-5 text-sm text-muted-foreground">
                {ALWAYS.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
              <p className={help}>Your media files are never in a backup.</p>
            </div>
            {PARTS.map((p) => {
              const bytes = partBytes(state.sizes, p.key)
              return (
                <label key={p.key} className="flex cursor-pointer items-start justify-between gap-4">
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      {p.label} {bytes !== null && <span className="font-normal text-muted-foreground">({formatBytes(bytes)})</span>}
                    </span>
                    <span className={help}>{p.help}</span>
                  </span>
                  <Switch checked={draft.parts[p.key]} onCheckedChange={(on) => set({ parts: { ...draft.parts, [p.key]: on } })} />
                </label>
              )
            })}
            <Button type="submit" className="self-start" disabled={!!busy}>
              Save
            </Button>
          </form>
        </SettingsSection>

        <SettingsSection
          icon={FolderOpen}
          title="Where"
          status={whereText(state.settings.destination, state.default_folder)}
          warning={sameDisk}
        >
          <form className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Kind</span>
              <Choice value={dest.kind} onChange={(kind) => setDest(kind === state.settings.destination.kind ? state.settings.destination : blank(kind as Destination['kind'], state.default_folder))} options={KINDS} aria-label="Kind" className="sm:max-w-md" />
            </div>
            {dest.kind === 'folder' ? (
              <div className="flex flex-col gap-2">
                <label htmlFor="backup-folder" className="text-sm font-medium">
                  Folder
                </label>
                <div className="flex flex-wrap gap-3">
                  <Input id="backup-folder" value={dest.path} onChange={(e) => setDest({ kind: 'folder', path: e.target.value })} required className="max-w-md" autoComplete="off" />
                  <Button type="button" variant="secondary" onClick={() => setPicking(!picking)} aria-expanded={picking}>
                    Browse…
                  </Button>
                </div>
                {picking && (
                  <FolderPicker
                    start={dest.path.startsWith('smb://') ? undefined : dest.path}
                    shares
                    onChoose={(chosen) => {
                      setDest({ kind: 'folder', path: chosen })
                      setPicking(false)
                    }}
                  />
                )}
                <p className={help}>A folder on the server, another disk, or a network share.</p>
                {sameDisk && <p className="text-sm text-warning">Backups are on the same disk as the server: choose another disk or a network share, so a failed disk doesn’t take them with it.</p>}
              </div>
            ) : dest.kind === 's3' ? (
              <>
                {field('s3-endpoint', 'Address', dest.endpoint, (endpoint) => setDest({ ...dest, endpoint }), 'https://s3.eu-central-1.amazonaws.com')}
                {field('s3-bucket', 'Bucket', dest.bucket, (bucket) => setDest({ ...dest, bucket }), 'my-backups')}
                {field('s3-key', 'Access key', dest.key_id, (key_id) => setDest({ ...dest, key_id }), 'AKIA…')}
                {secretField('Secret key')}
                {advanced && (
                  <>
                    {field('s3-region', 'Region', dest.region ?? '', (region) => setDest({ ...dest, region }), 'us-east-1', true)}
                    {field('s3-prefix', 'Folder in the bucket', dest.prefix ?? '', (prefix) => setDest({ ...dest, prefix }), 'lithium/', true)}
                  </>
                )}
                <p className={help}>Amazon S3, Backblaze B2, Cloudflare R2, MinIO, Wasabi or any S3-compatible storage.</p>
              </>
            ) : dest.kind === 'webdav' ? (
              <>
                {field('dav-url', 'Address', dest.url, (url) => setDest({ ...dest, url }), 'https://cloud.example.com/remote.php/dav/files/me/Backups')}
                {field('dav-user', 'User', dest.user ?? '', (user) => setDest({ ...dest, user }), '', true)}
                {secretField('Password', true)}
                <p className={help}>Nextcloud, ownCloud, a NAS or any WebDAV folder.</p>
              </>
            ) : (
              <>
                {field('sftp-host', 'Server', dest.host, (host) => setDest({ ...dest, host, host_key: null }), 'nas.local')}
                {advanced && (
                  <div className="flex flex-col gap-2">
                    <label htmlFor="sftp-port" className="text-sm font-medium">
                      Port
                    </label>
                    <Input id="sftp-port" type="number" min={1} max={65535} value={dest.port ?? 22} onChange={(e) => setDest({ ...dest, port: Number(e.target.value), host_key: null })} className="w-28" />
                  </div>
                )}
                {field('sftp-user', 'User', dest.user, (user) => setDest({ ...dest, user }), '')}
                {secretField('Password or private key')}
                {field('sftp-path', 'Folder', dest.path, (path) => setDest({ ...dest, path }), '/backups/lithium')}
                <p className={help}>{dest.host_key ? `Trusts this server’s key: ${dest.host_key}` : 'Test it once: Lithium then trusts this server’s key, and refuses another.'}</p>
              </>
            )}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={!!busy || !ready || (dest.kind === 'sftp' && !dest.host_key)}>
                Save
              </Button>
              <Button type="button" variant="secondary" onClick={() => void test()} disabled={!!busy || !ready}>
                {busy === 'test' ? 'Testing…' : 'Test'}
              </Button>
              {advanced && dest.kind === 'folder' && dest.path !== state.default_folder && (
                <Button type="button" variant="ghost" onClick={() => setDest({ kind: 'folder', path: state.default_folder })}>
                  Use the data folder
                </Button>
              )}
            </div>
          </form>
        </SettingsSection>

        <SettingsSection icon={CalendarClock} title="When" status={`${scheduleText(state.settings.schedule)}, keeps the last ${state.settings.keep}`}>
          <form className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
            <div className="flex flex-wrap gap-3">
              <Choice value={draft.schedule.every} onChange={(every) => set({ schedule: { ...draft.schedule, every: every as Settings['schedule']['every'] } })} options={EVERY} aria-label="How often" />
              {draft.schedule.every === 'weekly' && (
                <Choice value={String(draft.schedule.weekday)} onChange={(d) => set({ schedule: { ...draft.schedule, weekday: Number(d) } })} options={DAYS} aria-label="Day" />
              )}
              {draft.schedule.every !== 'off' && (
                <Choice value={String(draft.schedule.hour)} onChange={(h) => set({ schedule: { ...draft.schedule, hour: Number(h) } })} options={HOURS} aria-label="Time" className="sm:min-w-28" />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="backup-keep" className="text-sm font-medium">
                Backups to keep
              </label>
              <Input id="backup-keep" type="number" min={1} max={1000} value={draft.keep} onChange={(e) => set({ keep: Number(e.target.value) })} required className="w-28" />
              <p className={help}>Older backups of this server are deleted after each new one.</p>
            </div>
            <Button type="submit" className="self-start" disabled={!!busy}>
              Save
            </Button>
          </form>
        </SettingsSection>

        <SettingsSection icon={KeyRound} title="Password" status={state.has_password ? 'Backups are encrypted' : 'Not encrypted'}>
          <form className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
            <p className={help}>
              Encrypts new backups. Restoring one on another computer asks for this password: keep it somewhere safe, as nobody can open the backups without it. 7-Zip opens them too.
            </p>
            <SecretField id="backup-password" value={password} onChange={setPassword} saved={state.has_password} what="Backup password" className="max-w-md" autoComplete="new-password" />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={!!busy || !password}>
                Save
              </Button>
              {state.has_password && (
                <Button type="button" variant="ghost" onClick={() => void save(undefined, { password: '' })} disabled={!!busy}>
                  Stop encrypting
                </Button>
              )}
            </div>
          </form>
        </SettingsSection>

        <SettingsSection icon={Archive} title="Backups" status={files ? plural(files.length, 'backup') : listError ? 'Can’t reach the folder' : '…'} warning={!!listError} defaultOpen>
          <div className="flex flex-col gap-4">
            {listError && <p className="text-sm text-danger">{listError}</p>}
            {files?.length === 0 && <p className={help}>No backup in this folder yet.</p>}
            {files && files.length > 0 && (
              <ul className="flex flex-col divide-y divide-border">
                {files.map((f) => {
                  const date = backupDate(f)
                  return (
                    <li key={f.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
                      <div className="flex min-w-0 flex-1 items-baseline gap-2 text-sm">
                        <span className="shrink-0 font-medium tabular-nums">{date ? dateFormat.format(date) : f.name}</span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">{formatBytes(f.size)}</span>
                        {!f.ours && <span className="shrink-0 text-muted-foreground">from another server</span>}
                        {advanced && <span className="truncate text-xs text-muted-foreground">{f.name}</span>}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button size="sm" variant="secondary" onClick={() => void download(f.name)} disabled={!!busy}>
                          Download
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => void verify(f.name)} disabled={!!busy}>
                          {busy === `verify:${f.name}` ? 'Checking…' : 'Verify'}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setRestoring({ name: f.name })} disabled={!!busy}>
                          Restore…
                        </Button>
                        <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRemoving(f.name)} disabled={!!busy}>
                          Delete
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
            <Button variant="secondary" className="self-start" onClick={() => setRestoring({})}>
              Restore from a file…
            </Button>
          </div>
        </SettingsSection>
      </CardGrid>

      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this backup?</AlertDialogTitle>
            <AlertDialogDescription>{removing && (backupDate({ name: removing }) ? `The backup of ${dateFormat.format(backupDate({ name: removing }) as Date)}` : removing)} is deleted from the folder. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => removing && void remove(removing)}>
              Delete backup
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {restoring && <RestoreDialog name={restoring.name} onClose={() => setRestoring(null)} />}
    </ServerSettingsLayout>
  )
}
