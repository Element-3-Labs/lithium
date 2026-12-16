import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import ModelsEditor from '@/components/settings/ModelsEditor'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { aiConsents, hasConsent, withdrawConsent } from '@/lib/aiConsent'
import { assistantButton, loadAssistant, setAssistantButton } from '@/lib/assistant'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { activeKey } from '@/lib/servers'

/** Each server has its own models and choice: choosing another server reloads the page. */
export const keyByFullPath = true

/** Settings → AI assistant: the button, the model that answers, and the person's own models. */
export default function Page() {
  usePersonalServer()
  useTitle('AI assistant · Lithium')
  const button = assistantButton.use()
  aiConsents.use()
  const [mine, setMine] = useState<Schemas['MyAssistant'] | null>(null)
  const load = () => void unwrap(api().GET('/api/v1/me/assistant')).then(setMine).catch((e: Error) => toast.error(e.message))
  useEffect(load, [])

  async function choose(model: number | null) {
    try {
      setMine(await unwrap(api().PATCH('/api/v1/me/assistant', { body: { model } })))
      void loadAssistant()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const fallback = mine?.models.find((m) => m.id === mine.default_model)
  const answering = mine?.models.find((m) => m.id === mine.effective)
  return (
    <SettingsLayout
      title="AI assistant"
      description="Ask in words: “a horror movie for tonight”, “a playlist of calm jazz”, “what is this show about?”. It answers with titles and buttons, and does nothing until you press one."
      cards
    >
      <CardGrid>
        <SettingsSection icon={Sparkles} title="Assistant" scope="everywhere" status={!mine ? 'Loading…' : !mine.enabled ? 'Off on this server' : answering ? `Answers with ${answering.name}` : mine.server_models ? 'No model yet' : 'Add a model of your own'} defaultOpen>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="assistant-button">Show the assistant button</Label>
            <Switch id="assistant-button" checked={button} onCheckedChange={setAssistantButton} />
          </div>
          <p className="text-sm text-muted-foreground">Hidden, it still answers ⌘I (Ctrl+I), and voice commands it doesn’t understand.</p>
          {mine && !mine.enabled && <p className="text-sm text-muted-foreground">An admin turned the assistant off on this server.</p>}
          {mine?.enabled && !mine.server_models && (
            <p className="text-sm text-muted-foreground">This server’s AI models aren’t open to you. Add one of your own below and your assistant answers with it.</p>
          )}
          {mine?.enabled && (mine.server_models || mine.models.length > 0) && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="assistant-model">Model</Label>
              <Choice
                id="assistant-model"
                value={mine.chosen == null ? '' : String(mine.chosen)}
                options={[
                  ...(mine.server_models ? [{ value: '', label: fallback ? `The server’s choice (${fallback.name})` : 'The server’s choice (none yet)' }] : []),
                  ...mine.models.map((m) => ({ value: String(m.id), label: `${m.name}${m.mine ? ' (yours)' : ''}${m.tools_ok === false ? ' – can’t use tools' : ''}` })),
                ]}
                onChange={(value) => void choose(value ? Number(value) : null)}
                className="sm:w-full"
              />
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            What goes to the model’s service: your questions, the titles it looks up in your libraries, and, for picks for the household, what your profiles played. A model on your network keeps it all at home.
          </p>
          {answering && !answering.on_server && hasConsent(activeKey() ?? '', answering) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">You allowed this device to send them to {answering.name}.</p>
              <Button variant="secondary" size="sm" onClick={() => withdrawConsent(activeKey() ?? '', answering)}>
                Withdraw permission
              </Button>
            </div>
          )}
        </SettingsSection>
        {mine?.enabled && <ModelsEditor mine title="Your models" onChange={load} />}
      </CardGrid>
    </SettingsLayout>
  )
}
