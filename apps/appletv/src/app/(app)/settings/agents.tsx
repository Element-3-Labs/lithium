import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { Bot, KeyRound } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { QrLink } from '@/components/QrLink'
import { CardGrid, Labelled, ListRow, Muted, perServer, SettingsCard, SettingsLayout } from '@/components/settings/Settings'
import { Button, Field, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

type Scope = Schemas['Scope']
const LEVELS: { value: Scope; label: string; description: string }[] = [
  { value: 'read', label: 'Look only', description: 'See your libraries, playlists, requests and open apps.' },
  { value: 'control', label: 'Everyday use', description: 'Also play, make playlists, rate, request titles and drive your open apps. The one Home Assistant needs.' },
  { value: 'manage', label: 'Run the server', description: 'Also downloads, requests to decide, jobs, scans and the wanted list. Not settings, people or libraries.' },
  { value: 'full', label: 'Everything you can do', description: 'Also change settings, libraries and downloads, as you can.' },
]
const EXPIRY = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: 'A year' },
  { value: 'never', label: 'Never' },
]

/**
 * web pages/settings/agents.tsx, of the server chosen in "Settings for": the person's API tokens. A new
 * token shows once, to read off the screen or scan with a phone (the TV has no clipboard), with the
 * setup for Claude Code and other apps' MCP settings.
 */
export default perServer(Screen)

function Screen() {
  const { api, server, user } = useSession()
  const theme = useTheme()
  const [tokens, setTokens] = useState<Schemas['ApiToken'][]>([])
  const [name, setName] = useState('')
  const [scope, setScope] = useState<Scope>('control')
  const [expiry, setExpiry] = useState('90')
  const [made, setMade] = useState<Schemas['CreatedApiToken'] | null>(null)
  const load = useCallback(async () => setTokens(await unwrap(api.GET('/api/v1/me/tokens'))), [api])
  useEffect(() => void load().catch((e: Error) => notice.set(e.message)), [load])
  const admin = user?.role === 'owner' || user?.role === 'admin'

  async function create() {
    try {
      const token = await unwrap(api.POST('/api/v1/me/tokens', { body: { name: name.trim(), scope, expires_days: expiry === 'never' ? null : Number(expiry) } }))
      setMade(token)
      setName('')
      await load()
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  async function revoke(token: Schemas['ApiToken']) {
    try {
      await unwrap(api.DELETE('/api/v1/me/tokens/{id}', { params: { path: { id: token.id } } }))
      if (made?.id === token.id) setMade(null)
      await load()
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  const url = server ?? ''
  const setup = made ? `claude mcp add --transport http lithium ${url}/mcp --header "Authorization: Bearer ${made.secret}"` : ''
  const json = made ? JSON.stringify({ mcpServers: { lithium: { type: 'http', url: `${url}/mcp`, headers: { Authorization: `Bearer ${made.secret}` } } } }, null, 2) : ''
  const code = [type.bodySm, { borderRadius: radius.md, backgroundColor: theme.surfaceRaised, padding: space[3], fontFamily: 'Menlo', fontSize: px(12), color: colors.foreground }]

  return (
    <SettingsLayout title="Agents & API" description="Let AI agents and scripts use Lithium for you: find and play titles, make playlists, ask for movies, and drive your open apps. Each token acts as you, within the level you choose." cards>
      <CardGrid>
        <SettingsCard icon={KeyRound} title="New token" scope="account" status="For an agent, a script or an app" defaultOpen autoFocus>
          <View style={{ gap: space[6] }}>
            <Field label="What it’s for" value={name} maxLength={100} placeholder="Claude on my laptop" onChangeText={setName} autoCapitalize="sentences" />
            <View accessibilityLabel="What it may do" style={{ gap: space[2] }}>
              <Text style={[type.bodySm, { marginBottom: space[2], fontWeight: '500', color: colors.foreground }]}>What it may do</Text>
              {LEVELS.filter((level) => level.value !== 'manage' || admin).map((level) => (
                <Level key={level.value} level={level} on={scope === level.value} onPress={() => setScope(level.value)} />
              ))}
            </View>
            <Labelled label="Stops working after">
              <Select label="Stops working after" value={expiry} options={EXPIRY} onChange={setExpiry} minWidth={px(176)} />
            </Labelled>
            <Button primary label="Make a token" disabled={!name.trim()} onPress={() => void create()} />
          </View>

          {made && (
            <View accessibilityLabel={`Your token for “${made.name}”`} style={{ marginTop: space[4], gap: space[4], borderRadius: radius.lg, backgroundColor: theme.background, padding: space[5] }}>
              <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
                Your token for “{made.name}”
              </Text>
              <Muted>Note it now, or scan it with your phone: it’s shown only this once. Anyone who has it can use Lithium as you, within its level.</Muted>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[6] }}>
                <QrLink url={made.secret} label="Token" size={px(160)} />
              </View>
              <View style={{ gap: space[2] }}>
                <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>Add it to Claude Code</Text>
                <Text selectable style={code}>
                  {setup}
                </Text>
              </View>
              <View style={{ gap: space[2] }}>
                <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>Or in another app’s MCP settings</Text>
                <Text selectable style={code}>
                  {json}
                </Text>
              </View>
            </View>
          )}
        </SettingsCard>

        <SettingsCard icon={Bot} title="Your tokens" scope="account" status={tokens.length ? `${tokens.length} ${tokens.length === 1 ? 'token' : 'tokens'}` : 'None yet'} defaultOpen>
          {tokens.length === 0 ? (
            <Muted>None yet.</Muted>
          ) : (
            <View style={{ gap: space[2] }}>
              {tokens.map((token) => (
                <ListRow key={token.id}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>{token.name}</Text>
                    <Muted>
                      {LEVELS.find((l) => l.value === token.scope)?.label} · last used {timeAgo(token.last_used_at)}
                      {token.expires_at ? ` · stops ${new Date(token.expires_at).toLocaleDateString()}` : ' · never stops'}
                    </Muted>
                  </View>
                  <Button ghost label="Revoke" onPress={() => void revoke(token)} />
                </ListRow>
              ))}
            </View>
          )}
        </SettingsCard>
      </CardGrid>
      <View style={{ marginTop: space[8], alignItems: 'flex-start', gap: space[4] }}>
        <Text style={[type.bodySm, { color: colors.muted }]}>Every tool, the API and what each level allows: the documentation.</Text>
        <QrLink url={`https://lithium.stream/docs/mcp/#server=${encodeURIComponent(url)}`} label="The documentation" size={px(128)} />
      </View>
    </SettingsLayout>
  )
}

/** A level to choose (the web's radio row): a ring, filled in the accent when chosen, its name and what it allows. */
function Level({ level, on, onPress }: { level: (typeof LEVELS)[number]; on: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Focusable accessibilityRole="radio" accessibilityLabel={level.label} accessibilityHint={level.description} accessibilityState={{ checked: on }} radius={radius.lg} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[3], borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2] }}>
      <View style={{ marginTop: px(4), width: px(16), height: px(16), borderRadius: 9999, borderWidth: 1.5, borderColor: on ? theme.accent : colors.muted, alignItems: 'center', justifyContent: 'center' }}>{on && <View style={{ width: px(8), height: px(8), borderRadius: 9999, backgroundColor: theme.accent }} />}</View>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: colors.foreground }]}>{level.label}</Text>
        <Text style={[type.bodySm, { color: colors.muted }]}>{level.description}</Text>
      </View>
    </Focusable>
  )
}
