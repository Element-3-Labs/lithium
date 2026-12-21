import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getVersion } from '@tauri-apps/api/app'
import { listen } from '@tauri-apps/api/event'
import { Check, Copy, FolderOpen, Loader2, Play, RotateCw, Square, SquareArrowOutUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { describe, keep, parseLine, type LevelFilter, type Settings, type Snapshot, type Tone } from './model'
import { Backups } from './Backups'
import { Jobs } from './Jobs'
import { Setup } from './Setup'

type Tab = 'status' | 'jobs' | 'backups' | 'settings' | 'logs'
/** "Check for updates": its last answer. */
type UpdateCheck = { state: 'idle' | 'checking' | 'current' } | { state: 'failed'; message: string }

const DOT: Record<Tone, string> = { success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger', muted: 'bg-muted-foreground' }

export function App() {
  const [tab, setTab] = useState<Tab>('status')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [update, setUpdate] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [setUp, setSetUp] = useState<boolean | null>(null)
  const [check, setCheck] = useState<UpdateCheck>({ state: 'idle' })

  const checkNow = useCallback(async () => {
    setCheck({ state: 'checking' })
    try {
      const version = await invoke<string | null>('check_update')
      if (version) setUpdate(version)
      setCheck({ state: version ? 'idle' : 'current' })
    } catch (e) {
      setCheck({ state: 'failed', message: String(e) })
    }
  }, [])

  // The tray's "Check for Updates…" opens Settings and checks there.
  useEffect(() => {
    const off = listen('check-updates', () => void checkNow())
    return () => void off.then((stop) => stop())
  }, [checkNow])

  useEffect(() => {
    void invoke<{ setUp: boolean }>('settings_get').then((v) => setSetUp(v.setUp))
  }, [])

  useEffect(() => {
    void invoke<Snapshot>('state').then(setSnapshot)
    void invoke<string | null>('update_ready').then(setUpdate)
    const off = [
      listen<Snapshot>('server-state', (e) => setSnapshot(e.payload)),
      listen<string>('update-ready', (e) => setUpdate(e.payload)),
      listen<string>('show-tab', (e) => setTab(e.payload as Tab)),
      listen('update-installing', () => setInstalling(true)),
      listen<string>('update-failed', (e) => {
        setInstalling(false)
        setProblem(`The update didn’t install: ${e.payload}`)
      }),
    ]
    return () => off.forEach((p) => void p.then((stop) => stop()))
  }, [])

  /** Runs a command; its error shows above the tabs. */
  const run = useCallback(async (command: string, args?: Record<string, unknown>) => {
    setProblem(null)
    try {
      return await invoke(command, args)
    } catch (e) {
      setProblem(String(e))
    }
  }, [])

  if (setUp === null) return null
  if (!setUp) return <Setup onDone={() => setSetUp(true)} />
  return (
    <main className="flex min-h-dvh flex-col gap-5 px-6 pt-6 pb-8">
      <header className="flex items-center gap-3">
        <img src="/favicon.png" alt="" className="size-8" />
        <h1 className="text-lg font-semibold">Lithium Server</h1>
      </header>
      {problem && (
        <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-3 text-sm">
          {problem}
        </p>
      )}
      {update && (
        <div role="status" className="flex items-center gap-3 rounded-lg border border-primary bg-primary/10 px-4 py-3 text-sm">
          <span className="flex-1">{installing ? `Installing Lithium ${update}…` : `Lithium ${update} is ready.`}</span>
          <Button
            size="sm"
            disabled={installing}
            onClick={() => {
              setInstalling(true)
              setProblem(null)
              // Stays "installing" until the app restarts; an error lets the person try again.
              invoke('install_update').catch((e) => {
                setInstalling(false)
                setProblem(String(e))
              })
            }}
          >
            {installing && <Loader2 className="motion-safe:animate-spin" />} Install and restart
          </Button>
        </div>
      )}
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex-1 gap-5">
        <TabsList className="h-11 w-full">
          <TabsTrigger value="status" className="px-4">Status</TabsTrigger>
          <TabsTrigger value="jobs" className="px-4">Jobs</TabsTrigger>
          <TabsTrigger value="backups" className="px-4">Backups</TabsTrigger>
          <TabsTrigger value="settings" className="px-4">Settings</TabsTrigger>
          <TabsTrigger value="logs" className="px-4">Logs</TabsTrigger>
        </TabsList>
        <TabsContent value="status">{snapshot && <Status snapshot={snapshot} run={run} />}</TabsContent>
        <TabsContent value="jobs">{snapshot && <Jobs snapshot={snapshot} run={run} />}</TabsContent>
        <TabsContent value="backups">{snapshot && <Backups snapshot={snapshot} run={run} />}</TabsContent>
        <TabsContent value="settings">
          <SettingsTab run={run} onRestart={() => void run('restart')} updates={{ check, update, onCheck: () => void checkNow() }} />
        </TabsContent>
        <TabsContent value="logs">
          <Logs run={run} />
        </TabsContent>
      </Tabs>
    </main>
  )
}

type Run = (command: string, args?: Record<string, unknown>) => Promise<unknown>

function Status({ snapshot, run }: { snapshot: Snapshot; run: Run }) {
  const { title, detail, tone, action } = describe(snapshot)
  const busy = snapshot.phase === 'starting' || snapshot.phase === 'stopping' || snapshot.phase === 'restarting'
  const live = snapshot.phase === 'running' || snapshot.phase === 'starting'
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl bg-surface p-6" aria-live="polite">
        <div className="flex items-center gap-3">
          <span className={cn('size-2.5 rounded-full', DOT[tone], busy && 'animate-pulse')} aria-hidden />
          <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{detail}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {action === 'setup' && (
            <Button data-arrival onClick={() => void run('open_ui')}>
              <SquareArrowOutUpRight /> Set up your server
            </Button>
          )}
          {action === 'open' && (
            <Button data-arrival onClick={() => void run('open_ui')}>
              <SquareArrowOutUpRight /> Open Lithium
            </Button>
          )}
          {action === 'start' && (
            <Button data-arrival onClick={() => void run('start')}>
              <Play /> Start
            </Button>
          )}
          {live && (
            <Button variant="secondary" disabled={busy} onClick={() => void run('stop')}>
              <Square /> Stop
            </Button>
          )}
          {snapshot.phase === 'running' && (
            <Button variant="secondary" onClick={() => void run('restart')}>
              <RotateCw /> Restart
            </Button>
          )}
          {snapshot.suggestedPort != null && (
            <Button variant="secondary" onClick={() => void usePort(snapshot.suggestedPort!, run)}>
              Use port {snapshot.suggestedPort}
            </Button>
          )}
        </div>
      </section>
      {snapshot.phase === 'crashed' && <LogExcerpt />}
      {snapshot.phase === 'running' && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Other devices</h2>
          {snapshot.addresses.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">Phones, TVs and computers at home find the server by themselves. If one asks for an address, give it this:</p>
              <ul className="divide-y rounded-xl bg-surface">
                {snapshot.addresses.map((address) => (
                  <li key={address} className="flex items-center gap-3 px-4 py-2">
                    <span className="flex-1 font-mono text-sm">{address}</span>
                    <CopyButton text={address} label={`Copy ${address}`} />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Only this computer can reach the server. Turn on “Share with devices on your network” in Settings to watch on your TV or phone.</p>
          )}
        </section>
      )}
    </div>
  )
}

async function usePort(port: number, run: Run) {
  const view = await invoke<{ settings: Settings }>('settings_get')
  await run('settings_set', { settings: { ...view.settings, port } })
  await run('start')
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  )
}

/** The end of the log, under a crash. */
function LogExcerpt() {
  const [text, setText] = useState('')
  useEffect(() => {
    void invoke<string>('log_tail', { lines: 12 }).then(setText)
  }, [])
  if (!text) return null
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold">End of the log</h2>
      <pre className="max-h-64 overflow-auto rounded-xl bg-surface p-4 text-xs leading-relaxed whitespace-pre-wrap">
        {text.split('\n').map((l) => parseLine(l).message).join('\n')}
      </pre>
    </section>
  )
}

type Updates = { check: UpdateCheck; update: string | null; onCheck: () => void }

function SettingsTab({ run, onRestart, updates }: { run: Run; onRestart: () => void; updates: Updates }) {
  const [view, setView] = useState<{ settings: Settings; dataDir: string; defaultDataDir: string } | null>(null)
  const [restartNeeded, setRestartNeeded] = useState(false)

  const load = useCallback(() => void invoke<typeof view>('settings_get').then(setView), [])
  useEffect(load, [load])

  const save = async (patch: Partial<Settings>) => {
    if (!view) return
    const saved = (await run('settings_set', { settings: { ...view.settings, ...patch } })) as { restartNeeded: boolean } | undefined
    if (saved?.restartNeeded) setRestartNeeded(true)
    load()
  }

  if (!view) return null
  const { settings } = view
  return (
    <div className="flex flex-col gap-6">
      {restartNeeded && (
        <div role="status" className="flex items-center gap-3 rounded-lg border border-primary bg-primary/10 px-4 py-3 text-sm">
          <span className="flex-1">Restart the server to use the new settings.</span>
          <Button
            size="sm"
            onClick={() => {
              setRestartNeeded(false)
              onRestart()
            }}
          >
            Restart now
          </Button>
        </div>
      )}
      <ul className="rounded-xl bg-surface">
        <NameRow onRenamed={(restart) => restart && setRestartNeeded(true)} />
      </ul>
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Data folder</h2>
        <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
          <p className="font-mono text-sm break-all">{view.dataDir}</p>
          <p className="text-sm text-muted-foreground">
            The library’s database, artwork and keys. Choosing another folder moves nothing: to keep your library, stop the server and move this folder’s contents there first.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const dir = (await run('choose_folder')) as string | null | undefined
                if (dir) await save({ dataDir: dir })
              }}
            >
              <FolderOpen /> Choose another folder
            </Button>
            {settings.dataDir && (
              <Button variant="ghost" size="sm" onClick={() => void save({ dataDir: null })}>
                Use the default folder
              </Button>
            )}
          </div>
        </div>
      </section>
      <ul className="divide-y rounded-xl bg-surface">
        <Toggle label="Share with devices on your network" hint="Your TV, phone and other computers find the server and play from it. Off: only this computer can use it." checked={settings.share} onChange={(share) => void save({ share })} />
        <Toggle label="Start at login" hint="The server runs as soon as you log in to this computer." checked={settings.startAtLogin} onChange={(startAtLogin) => void save({ startAtLogin })} />
        <Toggle label="Start the server when the app opens" checked={settings.startServer} onChange={(startServer) => void save({ startServer })} />
        <Toggle label="Install updates automatically" hint="When nobody is watching or listening. Off: the app asks first." checked={settings.autoUpdate} onChange={(autoUpdate) => void save({ autoUpdate })} />
        <UpdatesRow {...updates} />
      </ul>
      <ul className="divide-y rounded-xl bg-surface">
          <Row label="Port" hint="Where the server listens. Devices you already set up keep the old port until you change it there.">
            <NumberField label="Port" value={settings.port} min={1} max={65535} onCommit={(port) => port != null && void save({ port })} />
          </Row>
          <Toggle label="Hardware acceleration" hint="Use this computer’s video encoder for conversions when it has one." checked={settings.hardwareAcceleration} onChange={(hardwareAcceleration) => void save({ hardwareAcceleration })} />
          <Row label="Conversions at once" hint="How many videos can be converted at the same time. Empty: 4.">
            <NumberField label="Conversions at once" value={settings.maxTranscodes} min={1} max={32} onCommit={(maxTranscodes) => void save({ maxTranscodes })} />
          </Row>
        </ul>
    </div>
  )
}

/** The server's name, saved when the field loses focus or on Enter. */
function NameRow({ onRenamed }: { onRenamed: (restartNeeded: boolean) => void }) {
  const [saved, setSaved] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    void invoke<string>('name_get').then(
      (name) => {
        setSaved(name)
        setText(name)
      },
      (e) => setError(String(e)),
    )
  }, [])
  const commit = async () => {
    const name = text.trim()
    if (saved == null || name === saved) return setText(saved ?? text)
    if ([...name].length < 1 || [...name].length > 100) {
      setError('Use 1 to 100 characters.')
      return setText(saved)
    }
    try {
      const result = await invoke<{ restartNeeded: boolean }>('name_set', { name })
      setSaved(name)
      setText(name)
      setError('')
      onRenamed(result.restartNeeded)
    } catch (e) {
      setError(String(e))
      setText(saved)
    }
  }
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <label htmlFor="server-name" className="text-sm font-medium">
            Name
          </label>
          <p className="mt-0.5 text-sm text-muted-foreground">How phones, TVs and other computers show this server.</p>
        </div>
        <Input
          id="server-name"
          className="w-56"
          value={text}
          maxLength={100}
          disabled={saved == null}
          aria-invalid={!!error}
          aria-describedby={error ? 'server-name-error' : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => e.key === 'Enter' && void commit()}
        />
      </div>
      {error && (
        <p id="server-name-error" role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  )
}

/** The app's version and "Check for updates"; the answer shows under the version. */
function UpdatesRow({ check, update, onCheck }: Updates) {
  const [version, setVersion] = useState('')
  useEffect(() => {
    void getVersion().then(setVersion)
  }, [])
  const status =
    check.state === 'checking' ? 'Checking for updates…'
    : update ? `Lithium ${update} is ready to install.`
    : check.state === 'current' ? 'Lithium is up to date.'
    : check.state === 'failed' ? `Couldn’t check for updates: ${check.message}`
    : 'Checked every hour.'
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <div className="flex-1">
        <p className="text-sm font-medium">Lithium {version}</p>
        <p role="status" className={cn('mt-0.5 text-sm text-muted-foreground', check.state === 'failed' && 'text-danger')}>{status}</p>
      </div>
      <Button variant="secondary" size="sm" disabled={check.state === 'checking'} onClick={onCheck}>
        <RotateCw className={cn(check.state === 'checking' && 'motion-safe:animate-spin')} /> Check for updates
      </Button>
    </li>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <div className="flex-1">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </li>
  )
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <Row label={label} hint={hint}>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </Row>
  )
}

/** A number saved when the field loses focus or on Enter; empty is null. */
function NumberField({ label, value, min, max, onCommit }: { label: string; value: number | null; min: number; max: number; onCommit: (value: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  useEffect(() => setText(value == null ? '' : String(value)), [value])
  const commit = () => {
    const n = text.trim() === '' ? null : Number(text)
    if (n != null && (!Number.isInteger(n) || n < min || n > max)) {
      setText(value == null ? '' : String(value))
      return
    }
    if (n !== value) onCommit(n)
  }
  return (
    <Input
      aria-label={label}
      inputMode="numeric"
      className="w-24 text-right tabular-nums"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

const FILTERS: { value: LevelFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'warnings', label: 'Warnings' },
  { value: 'errors', label: 'Errors' },
]

function Logs({ run }: { run: Run }) {
  const [text, setText] = useState('')
  const [filter, setFilter] = useState<LevelFilter>('all')
  const box = useRef<HTMLPreElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    const read = () => void invoke<string>('log_tail', { lines: 500 }).then(setText)
    read()
    const timer = setInterval(read, 2000)
    return () => clearInterval(timer)
  }, [])
  // Follows new lines while scrolled to the bottom.
  useEffect(() => {
    if (pinned.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text, filter])

  const lines = text ? text.split('\n').map(parseLine).filter((l) => keep(l, filter)) : []
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Show" className="flex gap-1 rounded-lg bg-muted p-0.75">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className="rounded-md px-3 py-1 text-sm text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground focus-visible:outline-1 focus-visible:outline-ring"
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <CopyButton text={text} label="Copy the log" />
        <Button variant="ghost" size="icon" aria-label="Open the logs folder" onClick={() => void run('open_logs')}>
          <FolderOpen />
        </Button>
      </div>
      <pre
        ref={box}
        tabIndex={0}
        aria-label="Server log"
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="h-[26rem] overflow-auto rounded-xl bg-surface p-4 text-xs leading-relaxed"
      >
        {lines.length === 0 ? (
          <span className="text-muted-foreground">Nothing here yet.</span>
        ) : (
          lines.map((l, i) => (
            <div key={i} className="whitespace-pre-wrap">
              {l.time && <span className="text-muted-foreground">{l.time} </span>}
              {l.level && <span className={cn(l.level === 'ERROR' ? 'text-danger' : l.level === 'WARN' ? 'text-warning' : 'text-muted-foreground')}>{l.level.padEnd(5)} </span>}
              {l.message}
            </div>
          ))
        )}
      </pre>
    </div>
  )
}
