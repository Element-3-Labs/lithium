import type { Schemas } from '@lithium/api-client'
import { ApiError, plural, unwrap, withScheme } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SecretField from '@/components/SecretField'
import { BrainCircuit, Pencil } from 'lucide-react'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'

type Model = Schemas['AiModel']
type Kind = Model['kind']

/** Each service: its name, where it answers (blank: the person's own address), a model to start from, and whether it needs a key. */
const KINDS: { kind: Kind; label: string; endpoint: string; model: string; placeholder: string; key: boolean }[] = [
  { kind: 'anthropic', label: 'Anthropic Claude', endpoint: 'https://api.anthropic.com', model: 'claude-opus-5-5', placeholder: 'claude-opus-5-5', key: true },
  { kind: 'openai', label: 'OpenAI', endpoint: 'https://api.openai.com/v1', model: '', placeholder: 'The model’s id, as OpenAI names it', key: true },
  { kind: 'gemini', label: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai', model: '', placeholder: 'The model’s id, as Google names it', key: true },
  { kind: 'mistral', label: 'Mistral', endpoint: 'https://api.mistral.ai/v1', model: '', placeholder: 'mistral-small-latest', key: true },
  { kind: 'openrouter', label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1', model: '', placeholder: 'provider/model', key: true },
  { kind: 'ollama', label: 'Ollama (on your network)', endpoint: 'http://localhost:11434/v1', model: '', placeholder: 'llama3.2', key: false },
  { kind: 'lmstudio', label: 'LM Studio (on your network)', endpoint: 'http://localhost:1234/v1', model: '', placeholder: 'The loaded model’s id', key: false },
  { kind: 'azure', label: 'Azure OpenAI', endpoint: '', model: '', placeholder: 'Your deployment’s name', key: true },
  { kind: 'openai_compatible', label: 'Other (OpenAI-compatible)', endpoint: '', model: '', placeholder: 'The model’s id', key: false },
]
const kindOf = (kind: Kind) => KINDS.find((k) => k.kind === kind)!

/** List prices, in US dollars per million input and output tokens: Claude's (Anthropic) and GPT-5.5's (OpenAI, Dec 2026). */
const KNOWN_PRICES: Record<string, [number, number]> = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-opus-4-7': [5, 25],
  'claude-opus-4-6': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-4-6': [3, 15],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-haiku-4-5': [1, 5],
  'gpt-5.5': [5, 30],
}
/** A model on the person's own network costs nothing per token. */
const LOCAL: Kind[] = ['ollama', 'lmstudio']

/** Prices as typed (empty: unknown). */
type Draft = { id?: number; kind: Kind; name: string; endpoint: string; model: string; api_key: string; key_set: boolean; price_input: string; price_output: string }
/** Known prices for a model, as the form shows them. */
const pricesFor = (kind: Kind, model: string) => {
  const known = LOCAL.includes(kind) ? [0, 0] : KNOWN_PRICES[model]
  return { price_input: known ? String(known[0]) : '', price_output: known ? String(known[1]) : '' }
}
const fresh = (kind: Kind): Draft => {
  const k = kindOf(kind)
  return { kind, name: k.label.replace(/ \(.*\)$/, ''), endpoint: k.endpoint, model: k.model, api_key: '', key_set: false, ...pricesFor(kind, k.model) }
}
const price = (typed: string) => (typed.trim() === '' ? null : Number(typed))
/** A model's list price, when it has none of its own: free on the person's own network. */
const listPrice = (m: Schemas['AiModel']): [number, number] | undefined => (LOCAL.includes(m.kind) ? [0, 0] : KNOWN_PRICES[m.model])

/**
 * "$1.20", "under $0.01", or the tokens when its prices aren't known. Without prices of its own, a
 * model's list price (`known`) counts.
 */
function spent(spend: Schemas['Spend'], known?: [number, number]): string {
  const cost = spend.cost ?? (known ? (spend.input_tokens * known[0] + spend.output_tokens * known[1]) / 1_000_000 : null)
  if (cost != null) return cost > 0 && cost < 0.01 ? 'under $0.01' : `$${cost.toFixed(2)}`
  const tokens = spend.input_tokens + spend.output_tokens
  return tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M tokens` : `${Math.round(tokens / 1000)}k tokens`
}

/** Server settings → AI models: the services Lithium may ask to recognize what file names hide. */
export default function Page() {
  useTitle('AI models · Lithium')
  const [models, setModels] = useState<Model[] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [tests, setTests] = useState<Record<number, Schemas['AiModelTest'] | 'testing'>>({})
  const [saving, setSaving] = useState(false)
  /** The models the draft's service offers, looked up as its address and key are entered. */
  const [catalog, setCatalog] = useState<{ models: Schemas['Offered'][]; error: string | null; loading: boolean } | null>(null)
  /** Typing the model's id by hand instead of choosing it. */
  const [custom, setCustom] = useState(false)

  const lookup = draft && { kind: draft.kind, endpoint: draft.endpoint, api_key: draft.api_key, model_id: draft.id ?? null }
  const lookupKey = JSON.stringify(lookup)
  useEffect(() => {
    if (!lookup) return setCatalog(null)
    setCatalog((c) => ({ models: c?.models ?? [], error: null, loading: true }))
    let current = true
    const timer = setTimeout(() => {
      void unwrap(api().POST('/api/v1/models/catalog', { body: { ...lookup, endpoint: lookup.endpoint || null, api_key: lookup.api_key || null } }))
        .then((found) => current && setCatalog({ models: found.models, error: found.error ?? null, loading: false }))
        .catch((e: Error) => current && setCatalog({ models: [], error: e.message, loading: false }))
    }, 500)
    return () => {
      current = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupKey])

  /** The server predates AI models (they came with an update). */
  const [unsupported, setUnsupported] = useState(false)
  const load = () =>
    void unwrap(api().GET('/api/v1/models'))
      .then(setModels)
      .catch((e: Error) => (e instanceof ApiError && e.status === 404 ? setUnsupported(true) : toast.error(e.message)))
  useEffect(load, [])

  async function save() {
    if (!draft) return
    setSaving(true)
    const body = {
      name: draft.name,
      kind: draft.kind,
      endpoint: draft.endpoint || null,
      model: draft.model,
      api_key: draft.api_key || null,
      price_input: price(draft.price_input),
      price_output: price(draft.price_output),
    }
    try {
      if (draft.id == null) await unwrap(api().POST('/api/v1/models', { body }))
      else await unwrap(api().PUT('/api/v1/models/{id}', { params: { path: { id: draft.id } }, body }))
      setDraft(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function test(id: number) {
    setTests((t) => ({ ...t, [id]: 'testing' }))
    try {
      const result = await unwrap(api().POST('/api/v1/models/{id}/test', { params: { path: { id } } }))
      setTests((t) => ({ ...t, [id]: result }))
    } catch (e) {
      setTests((t) => ({ ...t, [id]: { ok: false, message: (e as Error).message } }))
    }
  }

  async function remove(model: Model) {
    try {
      await unwrap(api().DELETE('/api/v1/models/{id}', { params: { path: { id: model.id } } }))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const kind = draft ? kindOf(draft.kind) : null
  return (
    <ServerSettingsLayout
      title="AI models"
      description="Models Lithium can ask to recognize titles its providers don’t find from the file name. Only the end of those files’ paths goes to the model’s service; a model on your network keeps them at home. Choose the one that helps in Matches."
      cards
    >
      {unsupported ? (
        <p className="text-muted-foreground">This server doesn’t have AI models yet. Update Lithium on it to use them.</p>
      ) : (
      <CardGrid>
      <SettingsSection icon={BrainCircuit} title="Models" status={!models ? 'Loading…' : models.length ? `${models.length} ${models.length === 1 ? 'model' : 'models'}` : 'None yet'} defaultOpen>
        {models?.length === 0 && <p className="text-muted-foreground">No model yet.</p>}
        {models && models.length > 0 && (
          <ul className="flex flex-col gap-3">
            {models.map((m) => {
              const result = tests[m.id]
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-4 rounded-lg bg-surface-raised p-4">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{m.name}</span>
                    <span className="truncate text-sm text-muted-foreground">
                      {kindOf(m.kind).label} · {m.model}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {m.all_time.calls
                        ? `Spent ${spent(m.this_month, listPrice(m))} this month · ${spent(m.all_time, listPrice(m))} in all · ${plural(m.all_time.calls, 'call')}`
                        : 'Not used yet'}
                    </span>
                    {result && (
                      <span role="status" className={result === 'testing' ? 'text-sm text-muted-foreground' : result.ok ? 'text-sm text-success' : 'text-sm text-danger'}>
                        {result === 'testing' ? 'Asking…' : result.ok ? 'It answers.' : result.message}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="secondary" disabled={result === 'testing'} onClick={() => void test(m.id)}>
                      Test
                    </Button>
                    <Button variant="secondary" onClick={() => setDraft({
                          id: m.id,
                          kind: m.kind,
                          name: m.name,
                          endpoint: m.endpoint,
                          model: m.model,
                          api_key: '',
                          key_set: m.key_set,
                          price_input: m.price_input == null ? '' : String(m.price_input),
                          price_output: m.price_output == null ? '' : String(m.price_output),
                        })}>
                      Edit
                    </Button>
                    <Button variant="ghost" onClick={() => void remove(m)}>
                      Remove
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {!draft && (
          <Button className="self-start" onClick={() => setDraft(fresh('anthropic'))}>
            Add a model
          </Button>
        )}
      </SettingsSection>

        {draft && kind && (
          <SettingsSection key={draft.id ?? 'new'} icon={Pencil} title={draft.id == null ? 'Add a model' : `Edit ${draft.name}`} status={kind.label} defaultOpen>
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="model-kind">Service</Label>
              <Choice
                id="model-kind"
                value={draft.kind}
                options={KINDS.map((k) => ({ value: k.kind, label: k.label }))}
                onChange={(value) => {
                  setCustom(false)
                  setDraft(draft.id == null ? fresh(value as Kind) : { ...draft, kind: value as Kind, endpoint: kindOf(value as Kind).endpoint })
                }}
                className="sm:w-full"
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="model-name">Name</Label>
                <Input id="model-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required className="h-11" />
              </div>
              <ModelField draft={draft} placeholder={kind.placeholder} catalog={catalog} custom={custom} setCustom={setCustom} onChange={(model) => setDraft({ ...draft, model, ...(KNOWN_PRICES[model] ? pricesFor(draft.kind, model) : {}) })} />
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Price per million tokens (US dollars)</legend>
              <div className="flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-sm">
                  Input
                  <Input type="number" min="0" step="0.01" inputMode="decimal" value={draft.price_input} onChange={(e) => setDraft({ ...draft, price_input: e.target.value })} className="h-11 w-28" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  Output
                  <Input type="number" min="0" step="0.01" inputMode="decimal" value={draft.price_output} onChange={(e) => setDraft({ ...draft, price_output: e.target.value })} className="h-11 w-28" />
                </label>
              </div>
              <p className="text-sm text-muted-foreground">To show what it spends. Filled in for Claude’s models; for others, see the service’s price list. Leave empty to count tokens only.</p>
            </fieldset>
            <div className="flex flex-col gap-2">
              <Label htmlFor="model-endpoint">Address</Label>
              <Input
                id="model-endpoint"
                value={draft.endpoint}
                onChange={(e) => setDraft({ ...draft, endpoint: e.target.value })}
                onBlur={(e) => setDraft({ ...draft, endpoint: withScheme(e.target.value) })}
                placeholder={draft.kind === 'azure' ? 'https://your-resource.openai.azure.com' : 'http://…/v1'}
                required={!kind.endpoint}
                spellCheck={false}
                className="h-11 font-mono text-sm"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="model-key">API key{kind.key ? '' : ' (if it asks for one)'}</Label>
              <SecretField
                id="model-key"
                value={draft.api_key}
                onChange={(api_key) => setDraft({ ...draft, api_key })}
                saved={draft.key_set}
                what="API key"
                required={kind.key && !draft.key_set}
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {draft.id == null ? 'Add' : 'Save'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </form>
          </SettingsSection>
        )}
      </CardGrid>
      )}
    </ServerSettingsLayout>
  )
}

/** The model: chosen from what the service offers, or typed by hand ("Custom…", or when it can't list them). */
function ModelField({
  draft,
  placeholder,
  catalog,
  custom,
  setCustom,
  onChange,
}: {
  draft: Draft
  placeholder: string
  catalog: { models: Schemas['Offered'][]; error: string | null; loading: boolean } | null
  custom: boolean
  setCustom: (custom: boolean) => void
  onChange: (model: string) => void
}) {
  const listed = catalog?.models ?? []
  // A model saved by hand that the service doesn't list stays typed.
  const choosing = listed.length > 0 && !custom && (!draft.model || listed.some((m) => m.id === draft.model))
  const hint = catalog?.loading ? 'Looking up its models…' : catalog?.error ? `${catalog.error[0]!.toUpperCase()}${catalog.error.slice(1).replace(/\.$/, '')}. Type the model’s id.` : null
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="model-id">Model</Label>
      {choosing ? (
        <Choice
          id="model-id"
          value={draft.model}
          placeholder="Choose a model"
          required
          options={[...listed.map((m) => ({ value: m.id, label: m.name === m.id ? m.id : `${m.name} (${m.id})` })), { value: CUSTOM, label: 'Custom…' }]}
          onChange={(value) => (value === CUSTOM ? setCustom(true) : onChange(value))}
          className="sm:w-full"
        />
      ) : (
        <Input id="model-id" value={draft.model} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} required spellCheck={false} className="h-11 font-mono text-sm" />
      )}
      {!choosing && listed.length > 0 && (
        <button
          type="button"
          className="self-start text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          onClick={() => {
            setCustom(false)
            onChange('')
          }}
        >
          Choose from its {listed.length} models
        </button>
      )}
      {!choosing && hint && (
        <p className="text-sm text-muted-foreground" role="status">
          {hint}
        </p>
      )}
    </div>
  )
}

const CUSTOM = '__custom'
