import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import LocalModelsCard from '@/components/settings/LocalModelsCard'
import ModelsEditor from '@/components/settings/ModelsEditor'
import SettingsSection from '@/components/settings/SettingsSection'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { loadAssistant } from '@/lib/assistant'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'

/** Server settings → AI models: the services Lithium may ask, to recognize titles and to answer the assistant. */
export default function Page() {
  useTitle('AI models · Lithium')
  const [unsupported, setUnsupported] = useState(false)
  const [models, setModels] = useState<Schemas['AiModel'][]>([])
  /** Bumped when a downloaded model joins the list, to load it again. */
  const [added, setAdded] = useState(0)
  return (
    <ServerSettingsLayout
      title="AI models"
      description="Models Lithium can ask to recognize titles its providers don’t find from the file name, and to answer the assistant. Only the end of those files’ paths goes to the model’s service; a model on your network, or on this server, keeps them at home. Choose the one that helps in Matches."
      cards
    >
      {unsupported ? (
        <p className="text-muted-foreground">This server doesn’t have AI models yet. Update Lithium on it to use them.</p>
      ) : (
        <CardGrid>
          <ModelsEditor key={added} onChange={setModels} onUnsupported={() => setUnsupported(true)} />
          <AssistantCard key={`assistant-${added}`} models={models} />
          <LocalModelsCard models={models} onAdded={() => setAdded((n) => n + 1)} />
        </CardGrid>
      )}
    </ServerSettingsLayout>
  )
}

type Group = Schemas['AssistantGroup']

/** What an admin's assistant may change, one switch each (the server's `AssistantGroup`). */
const GROUPS: { id: Group; label: string; does: string; confirmed?: boolean }[] = [
  { id: 'downloads', label: 'Downloads', does: 'Pause, resume, remove, prioritize, grab a release, retry an import.' },
  { id: 'requests', label: 'Requests', does: 'Approve or decline people’s requests.' },
  { id: 'wanted', label: 'Wanted list', does: 'Add and remove titles and artists, monitor, search now.' },
  { id: 'upkeep', label: 'Library upkeep', does: 'Scan, refresh metadata, fix matches, organize, run jobs.' },
  { id: 'download_settings', label: 'Download settings', does: 'Folder, speed, sharing, languages, release rules, quality profiles.', confirmed: true },
  { id: 'indexers_subtitles', label: 'Indexers & subtitles', does: 'Add, edit, test or turn off indexers; subtitle providers and languages.', confirmed: true },
  { id: 'users', label: 'Users & access', does: 'Invite, edit or remove users, and which libraries each one sees.', confirmed: true },
  { id: 'libraries_server', label: 'Libraries & server', does: 'Libraries and folders, server settings, notifications, backups, linked servers.', confirmed: true },
]

/** The assistant for everyone: on or off, and the model that answers those who chose none. */
function AssistantCard({ models }: { models: Schemas['AiModel'][] }) {
  const [settings, setSettings] = useState<Schemas['AssistantSettings'] | null>(null)
  useEffect(() => void unwrap(api().GET('/api/v1/assistant/settings')).then(setSettings).catch(() => {}), [])
  async function save(next: Schemas['AssistantSettings']) {
    const before = settings
    setSettings(next)
    try {
      setSettings(await unwrap(api().PUT('/api/v1/assistant/settings', { body: next })))
      void loadAssistant()
    } catch (e) {
      setSettings(before)
      toast.error((e as Error).message)
    }
  }
  if (!settings) return null
  const chosen = models.find((m) => m.id === settings.default_model)
  const groups = settings.admin_groups ?? []
  return (
    <SettingsSection icon={Sparkles} title="Assistant" status={!settings.enabled ? 'Off' : chosen ? `Answers with ${chosen.name}` : 'No model chosen'} description="Ask in words for something to watch, a playlist, a request; it answers with titles and buttons. People can also add their own models in their settings.">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="assistant-on">The assistant, for everyone on this server</Label>
        <Switch id="assistant-on" checked={settings.enabled} onCheckedChange={(enabled) => void save({ ...settings, enabled })} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="assistant-model">Model for those who choose none</Label>
        <Choice
          id="assistant-model"
          value={settings.default_model == null ? '' : String(settings.default_model)}
          placeholder="Choose a model"
          options={[{ value: '', label: 'None: only people with their own model' }, ...models.map((m) => ({ value: String(m.id), label: m.tools_ok === false ? `${m.name} (can’t use tools)` : m.name }))]}
          onChange={(value) => void save({ ...settings, default_model: value ? Number(value) : null })}
          className="sm:w-full"
        />
        <p className="text-sm text-muted-foreground">It is everyone’s, whether or not “Everyone can use it” is checked: those models are the ones people may also pick themselves.</p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-medium">What it may do for admins</legend>
        <p className="text-sm text-muted-foreground">Asked by an admin, the assistant runs the server too. Deleting, settings and users wait for their Apply. It never touches tokens, sign-ins, AI models, restores or updates.</p>
        {GROUPS.map((group) => {
          const on = groups.includes(group.id)
          return (
            <div key={group.id} className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor={`assistant-group-${group.id}`}>{group.label}</Label>
                <p id={`assistant-group-${group.id}-does`} className="text-sm text-muted-foreground">
                  {group.does}
                  {group.confirmed && ' Each change waits for Apply.'}
                </p>
              </div>
              <Switch
                id={`assistant-group-${group.id}`}
                aria-describedby={`assistant-group-${group.id}-does`}
                checked={on}
                onCheckedChange={(checked) => void save({ ...settings, admin_groups: checked ? [...groups, group.id] : groups.filter((g) => g !== group.id) })}
              />
            </div>
          )
        })}
      </fieldset>
    </SettingsSection>
  )
}
