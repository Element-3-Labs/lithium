import { useEffect, useState, type FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type SetupView = { name: string; dataDir: string; existing: string | null; port: number; portTaken: boolean }
type Field = 'name' | 'dataDir' | 'port'
type SetupError = { field: Field | null; message: string }

/** First launch: the server's name, data folder and port, asked before it ever starts. */
export function Setup({ onDone }: { onDone: () => void }) {
  const [view, setView] = useState<SetupView | null>(null)
  const [name, setName] = useState('')
  const [dataDir, setDataDir] = useState('')
  const [existing, setExisting] = useState<string | null>(null)
  const [port, setPort] = useState('')
  const [errors, setErrors] = useState<Partial<Record<Field | 'form', string>>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void invoke<SetupView>('setup_get').then((v) => {
      setView(v)
      setName(v.name)
      setDataDir(v.dataDir)
      setExisting(v.existing)
      setPort(String(v.port))
    })
  }, [])

  async function chooseFolder() {
    const dir = await invoke<string | null>('choose_folder')
    if (!dir) return
    setDataDir(dir)
    setErrors((e) => ({ ...e, dataDir: undefined }))
    const found = await invoke<string | null>('setup_inspect', { dataDir: dir })
    setExisting(found)
    if (found) setName(found)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const n = Number(port)
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      setErrors({ port: 'Choose a port between 1 and 65535.' })
      return
    }
    setBusy(true)
    setErrors({})
    try {
      await invoke('setup_finish', { name, dataDir, port: n })
      onDone()
    } catch (e) {
      const error = e as SetupError
      setErrors({ [error.field ?? 'form']: error.message ?? String(e) })
      setBusy(false)
    }
  }

  if (!view) return null
  const hint = (field: Field) =>
    errors[field] && (
      <p id={`${field}-error`} role="alert" className="text-sm text-danger">
        {errors[field]}
      </p>
    )
  return (
    <main className="flex min-h-dvh flex-col justify-center px-6 py-8">
      <form onSubmit={submit} className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2">
          <img src="/favicon.png" alt="" className="size-10" />
          <h1 className="text-2xl font-semibold tracking-tight">Set up Lithium Server</h1>
          <p className="text-sm text-muted-foreground">Name the server and choose where it keeps its library. You can change both later in Settings.</p>
        </header>

        <div className="flex flex-col gap-2">
          <Label htmlFor="setup-name">Name</Label>
          <Input
            id="setup-name"
            data-arrival
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name}
            aria-describedby="setup-name-hint name-error"
            className="h-11"
          />
          <p id="setup-name-hint" className="text-sm text-muted-foreground">
            How phones, TVs and other computers show this server.
          </p>
          {hint('name')}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium" id="setup-folder-label">
            Data folder
          </span>
          <p className="rounded-lg bg-surface px-3 py-2 font-mono text-sm break-all" aria-labelledby="setup-folder-label">
            {dataDir}
          </p>
          <p className="text-sm text-muted-foreground">
            {existing ? `This folder already holds a Lithium server, “${existing}”: it starts with its library as it is.` : 'The library’s database, artwork and keys. Your media stays where it is.'}
          </p>
          <div>
            <Button type="button" variant="secondary" size="sm" onClick={() => void chooseFolder()}>
              <FolderOpen /> Choose another folder
            </Button>
          </div>
          {hint('dataDir')}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="setup-port">Port</Label>
          <Input
            id="setup-port"
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            aria-invalid={!!errors.port}
            aria-describedby="setup-port-hint port-error"
            className="h-11 w-28 tabular-nums"
          />
          <p id="setup-port-hint" className="text-sm text-muted-foreground">
            {view.portTaken ? `Another program uses port 8730, so ${view.port} is suggested.` : 'Where devices reach the server. Keep 8730 unless another program needs it.'}
          </p>
          {hint('port')}
        </div>

        {errors.form && (
          <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-3 text-sm">
            {errors.form}
          </p>
        )}
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? 'Starting…' : 'Start the server'}
        </Button>
      </form>
    </main>
  )
}
