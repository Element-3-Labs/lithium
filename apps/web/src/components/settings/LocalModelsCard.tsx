import type { Schemas } from '@lithium/api-client'
import { formatBytes, unwrap } from '@lithium/core'
import { HardDrive } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import SettingsSection from '@/components/settings/SettingsSection'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { api } from '@/lib/connection'
import { useAdvanced } from '@/lib/session'

type Local = Schemas['LocalModels']
type Download = Schemas['ModelDownload']

const GB = 1024 ** 3

/**
 * Server settings → AI models → Run on this server: models the server downloads and runs itself, chosen
 * from a list sized to its memory (any GGUF file from Hugging Face under Advanced). Once in, one tap
 * makes one the assistant's or the matching model. `models`: the server's AI models; `onAdded`: a
 * model joined them.
 */
export default function LocalModelsCard({ models, onAdded }: { models: Schemas['AiModel'][]; onAdded: () => void }) {
  const [local, setLocal] = useState<Local | null>(null)
  const [advanced] = useAdvanced()
  const [url, setUrl] = useState('')
  const [assistant, setAssistant] = useState<Schemas['AssistantSettings'] | null>(null)
  const [matching, setMatching] = useState<number | null>(null)
  const last = useRef<Local | null>(null)

  const load = () =>
    unwrap(api().GET('/api/v1/models/local'))
      .then((next) => {
        // A download that ended without an error added a model.
        if (last.current?.downloads.some((d) => !d.error && !next.downloads.some((n) => n.file === d.file))) onAdded()
        last.current = next
        setLocal(next)
      })
      .catch((e: Error) => toast.error(e.message))
  useEffect(() => {
    void load()
    void unwrap(api().GET('/api/v1/assistant/settings')).then(setAssistant).catch(() => {})
    void unwrap(api().GET('/api/v1/matches/ai')).then((m) => setMatching(m.model_id ?? null)).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // A model removed (or renamed) in Models: the list says it again.
  const localIds = models
    .filter((m) => m.kind === 'local')
    .map((m) => `${m.id}:${m.name}`)
    .join()
  useEffect(() => {
    if (last.current) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localIds])
  // Progress, every second while something downloads.
  const downloading = local?.downloads.some((d) => !d.error) ?? false
  useEffect(() => {
    if (!downloading) return
    const timer = setInterval(() => void load(), 1000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloading])

  async function download(body: Schemas['LocalDownloadInput'], retry?: Download) {
    try {
      if (retry) await unwrap(api().DELETE('/api/v1/models/local/downloads/{file}', { params: { path: { file: retry.file } } }))
      await unwrap(api().POST('/api/v1/models/local', { body }))
      setUrl('')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  async function cancel(d: Download) {
    try {
      await unwrap(api().POST('/api/v1/activity/{job}/cancel', { params: { path: { job: d.job } } }))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  async function useForAssistant(id: number) {
    if (!assistant) return
    try {
      setAssistant(await unwrap(api().PUT('/api/v1/assistant/settings', { body: { ...assistant, default_model: id } })))
      toast.success('The assistant answers with it now')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  async function useForMatching(id: number) {
    try {
      setMatching((await unwrap(api().PUT('/api/v1/matches/ai', { body: { model_id: id } }))).model_id ?? null)
      toast.success('Matches asks it now')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!local) return null
  const memory = local.memory_bytes / GB
  const free = local.free_bytes == null ? '' : `, ${formatBytes(local.free_bytes)} free`
  const failedOf = (file: string) => local.downloads.find((d) => d.file === file)
  // Downloads of addresses (not in the list) show below it, then the models they added.
  const others = local.downloads.filter((d) => !local.catalog.some((m) => m.file === d.file))
  const fromAddresses = models.filter((m) => m.kind === 'local' && !local.catalog.some((c) => c.model_id === m.id))
  const loadedBadge = (id: number | null | undefined) => id != null && id === local.loaded && <Badge variant="secondary">Loaded</Badge>
  /** One tap to make a downloaded model the assistant's or the one Matches asks. */
  const uses = (id: number, name: string) => (
    <>
      <Button variant="secondary" disabled={assistant?.default_model === id} onClick={() => void useForAssistant(id)} aria-label={`Use ${name} for the assistant`}>
        {assistant?.default_model === id ? 'The assistant’s' : 'Use for the assistant'}
      </Button>
      <Button variant="secondary" disabled={matching === id} onClick={() => void useForMatching(id)} aria-label={`Use ${name} for matching`}>
        {matching === id ? 'Used in Matches' : 'Use for matching'}
      </Button>
    </>
  )

  return (
    <SettingsSection
      icon={HardDrive}
      title="Run on this server"
      status={downloading ? 'Downloading…' : `${models.filter((m) => m.kind === 'local').length} downloaded`}
      description="Download a model and this server runs it: nothing leaves it, and nothing to pay. It needs memory: the bigger the model, the better its answers, and the slower on a machine without a strong graphics card."
      defaultOpen
    >
      {!local.supported ? (
        <p className="text-muted-foreground">Lithium can’t run AI models on this server’s platform yet. Ollama or LM Studio on your network work: add them in Models.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            This server has {Math.round(memory)} GB of memory{free}.
          </p>
          <ul className="flex flex-col gap-3" data-arrival>
            {local.catalog.map((m) => {
              const tooBig = m.memory_gb > memory + 0.5
              const d = failedOf(m.file)
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-4 rounded-lg bg-surface-raised p-4">
                  <div className={`flex min-w-0 flex-1 flex-col ${tooBig && m.model_id == null ? 'opacity-60' : ''}`}>
                    <span className="flex items-center gap-2 font-medium">
                      {m.name}
                      {loadedBadge(m.model_id)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatBytes(m.size)} · needs {m.memory_gb} GB of memory
                      {tooBig && m.model_id == null ? `, this server has ${Math.round(memory)} GB` : ''}
                    </span>
                    <span className="text-sm text-muted-foreground">{m.good_for}</span>
                    {d && <DownloadState d={d} />}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {d && !d.error ? (
                      <Button variant="secondary" onClick={() => void cancel(d)}>
                        Cancel
                      </Button>
                    ) : m.model_id != null ? (
                      uses(m.model_id, m.name)
                    ) : tooBig && !advanced ? null : (
                      <Button variant={tooBig ? 'secondary' : 'default'} onClick={() => void download({ catalog: m.id }, d)} aria-label={`Download ${m.name}`}>
                        {d?.error ? 'Try again' : tooBig ? 'Download anyway' : 'Download'}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
            {others.map((d) => (
              <li key={d.file} className="flex flex-wrap items-center gap-4 rounded-lg bg-surface-raised p-4">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{d.name}</span>
                  <DownloadState d={d} />
                </div>
                <Button variant="secondary" onClick={() => void (d.error ? api().DELETE('/api/v1/models/local/downloads/{file}', { params: { path: { file: d.file } } }).then(load) : cancel(d))}>
                  {d.error ? 'Dismiss' : 'Cancel'}
                </Button>
              </li>
            ))}
            {fromAddresses.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-4 rounded-lg bg-surface-raised p-4">
                <span className="flex min-w-0 flex-1 items-center gap-2 font-medium">
                  {m.name}
                  {loadedBadge(m.id)}
                </span>
                <div className="flex flex-wrap gap-2">{uses(m.id, m.name)}</div>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Once downloaded, a model is in Models above, where you test, rename or remove it.</p>
          {advanced && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void download({ url })
              }}
            >
              <Label htmlFor="local-model-url">Any GGUF file from Hugging Face</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="local-model-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://huggingface.co/…/model-Q4_K_M.gguf"
                  required
                  spellCheck={false}
                  className="h-11 min-w-0 flex-1 font-mono text-sm"
                />
                <Button type="submit">Download</Button>
              </div>
              <p className="text-sm text-muted-foreground">Its page or download address. Single-file models only; it needs about its size again in memory.</p>
            </form>
          )}
        </>
      )}
    </SettingsSection>
  )
}

/** A download's progress, or why it stopped. */
function DownloadState({ d }: { d: Download }) {
  if (d.error)
    return (
      <span role="status" className="text-sm text-danger">
        Download failed: {d.error}
      </span>
    )
  const percent = d.total ? Math.round((d.done / d.total) * 100) : 0
  return (
    <span className="mt-2 flex flex-col gap-1" role="status">
      <Progress value={percent} aria-label={`Downloading ${d.name}`} />
      <span className="text-sm text-muted-foreground">
        {d.total ? `${formatBytes(d.done)} of ${formatBytes(d.total)}` : formatBytes(d.done)} · {d.total ? `${percent}%` : 'Starting…'}
      </span>
    </span>
  )
}
