import type { Schemas } from '@lithium/api-client'
import { reloadHome } from '@/lib/nav'
import { ApiError, unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useState } from 'react'
import FolderPicker from '@/components/FolderPicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { absolute, api } from '@/lib/connection'
import { useAdvanced } from '@/lib/session'

type Inspection = Schemas['BackupInspection']
type Step = 'choose' | 'password' | 'summary' | 'restarting'

const help = 'text-sm text-muted-foreground'
const PART_NAMES: Record<keyof Schemas['BackupParts'], string> = {
  history: 'watch history',
  subtitles: 'downloaded subtitles',
  torrents: 'torrent progress',
  artwork: 'artwork',
  thumbnails: 'preview pictures',
}
/** The running server process's boot mark, or null while it's down. */
const bootMark = () =>
  fetch(absolute('/api/v1/health'), { cache: 'no-store', signal: AbortSignal.timeout(2000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((h: { boot?: string } | null) => h?.boot ?? null)
    .catch(() => null)
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || path

/**
 * Restores a backup over this server: a backup at the destination (`name`), or one chosen here (an
 * upload, or a file on the server). The server then restarts to swap its data, and the page reloads.
 * `setup`: on a new server's setup screen (nobody signed in, so no folder browsing).
 */
export default function RestoreDialog({ name, setup, onClose }: { name?: string; setup?: boolean; onClose: () => void }) {
  const [advanced] = useAdvanced()
  const [step, setStep] = useState<Step>(name ? 'password' : 'choose')
  const [file, setFile] = useState<File | null>(null)
  const [path, setPath] = useState('')
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [remaps, setRemaps] = useState<Record<string, string>>({})
  const [picking, setPicking] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The upload went through: inspecting again (with a password) reads the uploaded file.
  const [uploaded, setUploaded] = useState(false)
  /** The server process's boot mark before the restore: a new one means it restarted. */
  const [boot, setBoot] = useState<string | null>(null)

  async function inspect(source: { name?: string; path?: string }) {
    setError(null)
    setBusy('Opening the backup…')
    try {
      const body = { ...source, password: password || undefined }
      const result = await unwrap(api().POST('/api/v1/server/restore/inspect', { body }))
      setInspection(result)
      setStep('summary')
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        if (needsPassword) setError('That password doesn’t open this backup.')
        setNeedsPassword(true)
        setStep('password')
      } else {
        setError((e as Error).message)
        if (!name && !uploaded) setStep('choose')
      }
    } finally {
      setBusy(null)
    }
  }

  const source = () => (name ? { name } : path.trim() && !uploaded ? { path: path.trim() } : {})

  // A backup from the list opens straight away.
  useEffect(() => {
    if (name) void inspect({ name })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name])

  async function choose(event: FormEvent) {
    event.preventDefault()
    if (file) {
      setError(null)
      setBusy(`Uploading ${file.name}…`)
      try {
        // shortcut: fetch shows no upload progress; an XHR with onprogress would, for multi-GB backups.
        await unwrap(
          api().PUT('/api/v1/server/restore/upload', {
            body: file as never,
            bodySerializer: (b: unknown) => b as Blob,
            headers: { 'Content-Type': 'application/zip' },
          }),
        )
        setUploaded(true)
      } catch (e) {
        setError((e as Error).message)
        setBusy(null)
        return
      }
      await inspect({})
    } else if (path.trim()) {
      await inspect({ path: path.trim() })
    }
  }

  async function apply() {
    setError(null)
    setBusy('Getting the backup ready…')
    try {
      const list = Object.entries(remaps)
        .filter(([from, to]) => to.trim() && to.trim() !== from)
        .map(([from, to]) => ({ from, to: to.trim() }))
      setBoot(await bootMark())
      await unwrap(api().POST('/api/v1/server/restore/apply', { body: { remaps: list } }))
      setStep('restarting')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // Wait for the server to come back as a new process, then reload into the restored server.
  useEffect(() => {
    if (step !== 'restarting') return
    let stop = false
    const timer = setInterval(() => {
      void bootMark().then((now) => {
        if (now && now !== boot && !stop) {
          stop = true
          // From setup, the restored server has accounts: leave the setup screen.
          if (setup) reloadHome()
          else location.reload()
        }
      })
    }, 1000)
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [step, boot, setup])

  const m = inspection?.manifest
  const missing = inspection?.folders.filter((f) => !f.found) ?? []
  const parts = m ? (Object.keys(PART_NAMES) as (keyof Schemas['BackupParts'])[]).filter((p) => m.parts[p]).map((p) => PART_NAMES[p]) : []

  return (
    <Dialog open onOpenChange={(open) => !open && step !== 'restarting' && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-8 sm:max-w-xl">
        {step === 'choose' && (
          <form className="flex flex-col gap-5" onSubmit={(e) => void choose(e)}>
            <DialogHeader>
              <DialogTitle>Restore from a backup</DialogTitle>
              <DialogDescription>Choose a Lithium backup file (.zip).</DialogDescription>
            </DialogHeader>
            <Input type="file" accept=".zip,application/zip" aria-label="Backup file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-arrival />
            {(advanced || setup) && (
              <div className="flex flex-col gap-2">
                <label htmlFor="restore-path" className="text-sm font-medium">
                  Or a file on the server
                </label>
                <Input id="restore-path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/path/to/lithium-backup.zip or smb://…" disabled={!!file} autoComplete="off" />
              </div>
            )}
            {error && <p className="text-sm text-danger">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!!busy || (!file && !path.trim())}>
                {busy ?? 'Open'}
              </Button>
            </DialogFooter>
          </form>
        )}

        {step === 'password' && (
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              void inspect(source())
            }}
          >
            <DialogHeader>
              <DialogTitle>{needsPassword ? 'This backup is encrypted' : 'Opening the backup…'}</DialogTitle>
              {needsPassword && <DialogDescription>Enter the password that was set when it was made.</DialogDescription>}
            </DialogHeader>
            {needsPassword && <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Backup password" autoComplete="off" required autoFocus />}
            {busy && !needsPassword && <p className={help}>{busy}</p>}
            {error && <p className="text-sm text-danger">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              {needsPassword && (
                <Button type="submit" disabled={!!busy || !password}>
                  {busy ?? 'Open'}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}

        {step === 'summary' && m && inspection && (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>Restore {m.server_name}?</DialogTitle>
              <DialogDescription>
                Backed up {new Date(m.created).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })} by Lithium {m.server_version}
                {parts.length > 0 && `, with ${parts.join(', ')}`}.
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm">
              Everything on this server is replaced by the backup: accounts, libraries, settings and history. What’s here now is kept aside in the data folder. Your media files aren’t touched.
            </p>
            {!inspection.same_server && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                This server becomes {m.server_name}, with its identity. Turn the old server off: two servers with the same identity confuse remote access and sharing.
              </p>
            )}
            {missing.length > 0 && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-medium">Library folders not found here</h3>
                  <p className={help}>Choose where each one is on this computer. Leave one empty to fix it later in Libraries.</p>
                </div>
                {missing.map((f) => (
                  <div key={f.path} className="flex flex-col gap-2">
                    <label htmlFor={`remap-${f.path}`} className="text-sm">
                      {advanced || setup ? f.path : folderName(f.path)}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Input id={`remap-${f.path}`} value={remaps[f.path] ?? ''} onChange={(e) => setRemaps({ ...remaps, [f.path]: e.target.value })} placeholder="Its new place" className="min-w-0 flex-1" autoComplete="off" />
                      {!setup && (
                        <Button type="button" variant="secondary" onClick={() => setPicking(picking === f.path ? null : f.path)} aria-expanded={picking === f.path}>
                          Browse…
                        </Button>
                      )}
                    </div>
                    {picking === f.path && (
                      <FolderPicker
                        shares
                        onChoose={(chosen) => {
                          setRemaps({ ...remaps, [f.path]: chosen })
                          setPicking(null)
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
            {error && <p className="text-sm text-danger">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} disabled={!!busy}>
                Cancel
              </Button>
              <Button className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void apply()} disabled={!!busy} data-arrival>
                {busy ?? 'Replace this server and restart'}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'restarting' && (
          <div className="flex flex-col gap-3" role="status" aria-live="polite">
            <DialogHeader>
              <DialogTitle>Restarting…</DialogTitle>
              <DialogDescription>The server restarts to finish the restore. This page reloads once it’s back.</DialogDescription>
            </DialogHeader>
            <p className={help}>If it doesn’t come back in a minute, start the server again: it finishes the restore as it starts.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
