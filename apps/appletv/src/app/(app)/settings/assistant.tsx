import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { BrainCircuit, Sparkles } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { CardGrid, Labelled, ListRow, Muted, perServer, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { Button, Select } from '@/components/ui'
import { aiConsents, hasConsent, loadConsents, withdrawConsent } from '@/lib/aiConsent'
import { assistantButton, loadAssistant, setAssistantButton } from '@/lib/assistant'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { px, space } from '@/theme'

/**
 * web pages/settings/assistant.tsx, of the server chosen in "Settings for": the button, the model that
 * answers. The person's own models are listed only: adding one means typing an API key, done from the
 * app on a computer or phone (the QR code opens that page).
 */
export default perServer(Screen)

function Screen() {
  const { api, key, server, user } = useSession()
  aiConsents.use()
  useEffect(() => void loadConsents(), [])
  const button = assistantButton.use()
  const [mine, setMine] = useState<Schemas['MyAssistant'] | null>(null)
  const load = useCallback(async () => setMine(await unwrap(api.GET('/api/v1/me/assistant'))), [api])
  useEffect(() => void load().catch((e: Error) => notice.set(e.message)), [load])

  async function choose(value: string) {
    try {
      setMine(await unwrap(api.PATCH('/api/v1/me/assistant', { body: { model: value ? Number(value) : null } })))
      void loadAssistant(api, key)
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  const fallback = mine?.models.find((m) => m.id === mine.default_model)
  const answering = mine?.models.find((m) => m.id === mine.effective)
  const own = mine?.models.filter((m) => m.mine) ?? []
  return (
    <SettingsLayout title="AI assistant" description="Ask in words: “a horror movie for tonight”, “a playlist of calm jazz”, “what is this show about?”. It answers with titles and buttons, and does nothing until you press one." cards>
      <CardGrid>
        <SettingsCard icon={Sparkles} title="Assistant" scope="everywhere" status={!mine ? 'Loading…' : !mine.enabled ? 'Off on this server' : answering ? `Answers with ${answering.name}` : mine.server_models ? 'No model yet' : 'Add a model of your own'} defaultOpen autoFocus>
          <View style={{ gap: space[6] }}>
            <SwitchRow title="Show the assistant button" hint="Hidden, voice commands it doesn’t understand still go to it." on={button} onChange={setAssistantButton} />
            {mine && !mine.enabled && <Muted>An admin turned the assistant off on this server.</Muted>}
            {mine?.enabled && !mine.server_models && <Muted>This server’s AI models aren’t open to you. Add one of your own (below) and your assistant answers with it.</Muted>}
            {mine?.enabled && (mine.server_models || mine.models.length > 0) && (
              <Labelled label="Model">
                <Select
                  label="Model"
                  minWidth={px(420)}
                  value={mine.chosen == null ? '' : String(mine.chosen)}
                  options={[
                    ...(mine.server_models ? [{ value: '', label: fallback ? `The server’s choice (${fallback.name})` : 'The server’s choice (none yet)' }] : []),
                    ...mine.models.map((m) => ({ value: String(m.id), label: `${m.name}${m.mine ? ' (yours)' : ''}${m.tools_ok === false ? ' – can’t use tools' : ''}` })),
                  ]}
                  onChange={(value) => void choose(value)}
                />
              </Labelled>
            )}
            <Muted>What goes to the model’s service: your questions, the titles it looks up in your libraries, and, for picks for the household, what your profiles played. A model on your network keeps it all at home.</Muted>
            {answering && user && !answering.on_server && hasConsent(key, user.uid, answering) && (
              <View style={{ gap: space[3], alignItems: 'flex-start' }}>
                <Muted>You allowed this Apple TV to send them to {answering.name}.</Muted>
                <Button label="Withdraw permission" onPress={() => withdrawConsent(key, user.uid, answering)} />
              </View>
            )}
          </View>
        </SettingsCard>
        {mine?.enabled && (
          <SettingsCard icon={BrainCircuit} title="Your models" status={own.length ? `${own.length} of your own` : 'None of your own'} description="A model of your own (your Claude or OpenAI key, or one on your computer) is added from Lithium on a computer or phone: typing a key with the remote is no fun.">
            <View style={{ gap: space[4] }}>
              {own.map((m) => (
                <ListRow key={m.id}>
                  <Muted>{m.name}</Muted>
                </ListRow>
              ))}
              <QrLink url={`${server ?? ''}/settings/assistant`} label="Open AI assistant settings on your phone" size={px(128)} />
            </View>
          </SettingsCard>
        )}
      </CardGrid>
    </SettingsLayout>
  )
}
