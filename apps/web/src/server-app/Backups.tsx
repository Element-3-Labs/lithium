import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { Schemas } from '@lithium/api-client'
import { formatBytes } from '@lithium/core'
import { FolderOpen, Play, SquareArrowOutUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { backupDate, whenText, whereText } from '@/lib/backups'
import type { Snapshot } from './model'

type State = Schemas['BackupState']
type File = Schemas['BackupFile']
type Inspection = Schemas['BackupInspection']
type Failure = { status: number; message: string }

/** A backup or restore request through the app (it adds the server's launch secret). */
function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return invoke<T>('backups_api', { method, path, body: body ?? null })
}
const failure = (e: unknown): Failure => (typeof e === 'object' && e && 'message' in e ? (e as Failure) : { status: 0, message: String(e) })
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const path = (name: string) => `/server/backups/${encodeURIComponent(name)}`

/** Backups of the server this app runs: status, back up now, the list, and restore. */
export function Backups({ snapshot, run }: { snapshot: Snapshot; run: (command: string) => Promise<unknown> }) {
  const [state, setState] = useState<State | null>(null)
  const [files, setFiles] = useState<File[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [removing, setRemoving] = useState<File | null>(null)
  const [restoring, setRestoring] = useState<{ name?: string; path?: string } | null>(null)
  const running = snapshot.phase === 'running'

  const load = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([call<State>('GET', '/server/backups/settings'), call<File[]>('GET', '/server/backups')])
      setState(s)
      setFiles(f)
      setError('')
    } catch (e) {
      setError(failure(e).message)
    }
  }, [])

  useEffect(() => {
    if (running) void load()
  }, [running, load])
  // A backup runs in the background: follow it until it ends.
  useEffect(() => {
    if (!state?.running) return
    const timer = setTimeout(() => void load(), 2000)
    return () => clearTimeout(timer)
  }, [state, load])

  async function act(key: string, work: () => Promise<void>) {
    setBusy(key)
    setError('')
    setNotice('')
    try {
      await work()
    } catch (e) {
      setError(failure(e).message)
    } finally {
      setBusy(null)
    }
  }

  /** Backs up to `path` from now on, once the server has checked it can write, list and delete there. */
  async function switchFolder(path: string) {
    if (!state) return
    const destination = { kind: 'folder' as const, path }
    await call('POST', '/server/backups/test', { destination, secret: null })
    setState(await call<State>('PUT', '/server/backups/settings', { settings: { ...state.settings, destination }, password: null, secret: null }))
    setFiles(await call<File[]>('GET', '/server/backups'))
    setNotice(`Backups now go to ${path}.`)
  }

  if (!running)
    return (
      <section className="flex flex-col items-start gap-4 rounded-xl bg-surface p-6">
        <p className="text-sm text-muted-foreground">Backups are made and restored by the server: start it to see them.</p>
        {(snapshot.phase === 'stopped' || snapshot.phase === 'crashed') && (
          <Button data-arrival onClick={() => void run('start')}>
            <Play /> Start
          </Button>
        )}
      </section>
    )

  const last = state?.last
  const folder = state && state.settings.destination.kind === 'folder' ? state.settings.destination.path || state.default_folder : null
  return (
    <div className="flex flex-col gap-6">
      {error && (
        <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-3 text-sm">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-success/50 bg-success/10 px-4 py-3 text-sm">
          {notice}
        </p>
      )}
      {state && (
        <section className="flex flex-col gap-4 rounded-xl bg-surface p-6" aria-live="polite">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Last backup</dt>
            <dd>
              {state.running ? 'Backing up now…' : last ? `${dateFormat.format(new Date(last.at))}${last.ok && last.size ? `, ${formatBytes(last.size)}` : ''}` : 'None yet'}
              {last && !last.ok && !state.running && <span className="block text-danger">It failed: {last.error}</span>}
            </dd>
            <dt className="text-muted-foreground">Next</dt>
            <dd>{state.next ? whenText(state.next) : 'Not scheduled'}</dd>
            <dt className="text-muted-foreground">Where</dt>
            <dd className="break-all">{whereText(state.settings.destination, state.default_folder)}</dd>
          </dl>
          <div className="flex flex-wrap gap-3">
            <Button
              data-arrival
              disabled={state.running || busy === 'now'}
              onClick={() =>
                void act('now', async () => {
                  await call('POST', '/server/backups')
                  await load()
                })
              }
            >
              {state.running ? 'Backing up…' : 'Back up now'}
            </Button>
            {folder && (
              <Button variant="secondary" onClick={() => void act('folder', () => invoke('open_folder', { path: folder }))}>
                <FolderOpen /> Open the folder
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={busy === 'choose'}
              onClick={() =>
                void act('choose', async () => {
                  const dir = await invoke<string | null>('choose_folder')
                  if (dir) await switchFolder(dir)
                })
              }
            >
              {folder ? 'Choose another folder' : 'Back up to a folder instead'}
            </Button>
            {folder && folder !== state.default_folder && (
              <Button variant="ghost" onClick={() => void act('default', () => switchFolder(state.default_folder))}>
                Use the default folder
              </Button>
            )}
            <Button variant="ghost" onClick={() => void act('settings', () => invoke('open_backup_settings'))}>
              <SquareArrowOutUpRight /> Change backup settings
            </Button>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 font-semibold">Backups</h2>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              const picked = await invoke<string | null>('choose_backup')
              if (picked) setRestoring({ path: picked })
            }}
          >
            Restore from a file…
          </Button>
        </div>
        {files && files.length === 0 && <p className="text-sm text-muted-foreground">No backups yet.</p>}
        {files && files.length > 0 && (
          <ul className="divide-y rounded-xl bg-surface">
            {files.map((f) => {
              const date = backupDate(f)
              return (
                <li key={f.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
                  <div className="flex min-w-0 flex-1 items-baseline gap-2 text-sm">
                    <span className="shrink-0 font-medium tabular-nums">{date ? dateFormat.format(date) : f.name}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{formatBytes(f.size)}</span>
                    {!f.ours && <span className="truncate text-muted-foreground">from another server</span>}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy === `verify:${f.name}`}
                      onClick={() =>
                        void act(`verify:${f.name}`, async () => {
                          await call('POST', `${path(f.name)}/verify`)
                          setNotice(`The backup of ${date ? dateFormat.format(date) : f.name} is complete and can be restored.`)
                        })
                      }
                    >
                      {busy === `verify:${f.name}` ? 'Verifying…' : 'Verify'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setRestoring({ name: f.name })}>
                      Restore…
                    </Button>
                    <Button variant="ghost" size="sm" className="text-danger" onClick={() => setRemoving(f)}>
                      Delete
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this backup?</AlertDialogTitle>
            <AlertDialogDescription>It’s removed from where backups go. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              onClick={() => {
                const name = removing!.name
                setRemoving(null)
                void act(`delete:${name}`, async () => {
                  await call('DELETE', path(name))
                  await load()
                })
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {restoring && <Restore source={restoring} onClose={() => setRestoring(null)} />}
    </div>
  )
}

/** Restores a backup: its password when it has one, what it holds, new places for missing folders, then restart. */
function Restore({ source, onClose }: { source: { name?: string; path?: string }; onClose: () => void }) {
  const [step, setStep] = useState<'checking' | 'password' | 'summary' | 'restarting'>('checking')
  const [password, setPassword] = useState('')
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [remaps, setRemaps] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const inspect = useCallback(
    async (pw?: string) => {
      setBusy(true)
      setError('')
      try {
        setInspection(await call<Inspection>('POST', '/server/restore/inspect', { ...source, password: pw || null }))
        setStep('summary')
      } catch (e) {
        const f = failure(e)
        if (f.status === 409) setStep('password')
        else if (pw !== undefined && f.status === 400) setError(f.message)
        else {
          setError(f.message)
          setStep(pw === undefined ? 'summary' : 'password')
        }
      } finally {
        setBusy(false)
      }
    },
    [source],
  )
  useEffect(() => void inspect(), [inspect])

  async function apply() {
    setBusy(true)
    setError('')
    try {
      await call('POST', '/server/restore/apply', { remaps: Object.entries(remaps).map(([from, to]) => ({ from, to })) })
      setStep('restarting')
    } catch (e) {
      setError(failure(e).message)
      setBusy(false)
    }
  }

  const m = inspection?.manifest
  const missing = inspection?.folders.filter((f) => !f.found) ?? []
  return (
    <Dialog open onOpenChange={(open) => !open && step !== 'restarting' && onClose()}>
      <DialogContent className="p-8">
        <DialogHeader>
          <DialogTitle>{step === 'restarting' ? 'Restoring…' : 'Restore this backup?'}</DialogTitle>
          <DialogDescription>
            {step === 'restarting'
              ? 'The server restarts with the backup. The Status tab shows it coming back; the files it replaced are kept in its data folder, under before-restore.'
              : 'It replaces this server: its accounts, libraries, settings and watch history.'}
          </DialogDescription>
        </DialogHeader>

        {step === 'checking' && <p className="text-sm text-muted-foreground">Checking the backup…</p>}

        {step === 'password' && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              void inspect(password)
            }}
          >
            <Label htmlFor="restore-password">This backup is encrypted. Its password:</Label>
            <Input id="restore-password" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} />
            <Button type="submit" className="self-start" disabled={busy || !password}>
              {busy ? 'Checking…' : 'Open the backup'}
            </Button>
          </form>
        )}

        {step === 'summary' && m && (
          <div className="flex flex-col gap-4 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
              <dt className="text-muted-foreground">Server</dt>
              <dd>
                {m.server_name}
                {inspection.same_server ? '' : ' (another server: this one takes its identity)'}
              </dd>
              <dt className="text-muted-foreground">Made</dt>
              <dd>{dateFormat.format(new Date(m.created))}</dd>
              <dt className="text-muted-foreground">Version</dt>
              <dd>Lithium {m.server_version}</dd>
            </dl>
            {missing.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="font-medium">These library folders aren’t on this computer. Choose their new place, or leave them to fix later:</p>
                <ul className="flex flex-col gap-2">
                  {missing.map((f) => (
                    <li key={f.path} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 font-mono text-xs break-all">
                        {f.path}
                        {remaps[f.path] && <span className="block text-muted-foreground">→ {remaps[f.path]}</span>}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const dir = await invoke<string | null>('choose_folder')
                          if (dir) setRemaps((r) => ({ ...r, [f.path]: dir }))
                        }}
                      >
                        Choose…
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        {step !== 'restarting' && (
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            {step === 'summary' && m && (
              <Button className="bg-danger text-white hover:bg-danger/90" disabled={busy} onClick={() => void apply()}>
                {busy ? 'Restoring…' : 'Restore and restart'}
              </Button>
            )}
          </DialogFooter>
        )}
        {step === 'restarting' && (
          <DialogFooter>
            <Button onClick={onClose}>Close</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
