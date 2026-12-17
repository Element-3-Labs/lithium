import type { Schemas } from '@lithium/api-client'
import { copyLabel, copyPlanLine, copyStatus, unwrap } from '@lithium/core'
import { HardDriveDownload } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { useServerEvents } from '@/lib/events'
import { failed, notice } from '@/lib/queue'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { createStore } from '@/lib/store'
import { colors, px, space, type } from '@/theme'
import type { MenuAction } from './ItemMenu'
import { Button, Dialog, ErrorText, Select } from './ui'

type Titled = Pick<Schemas['Item'], 'id' | 'kind' | 'title' | 'can_copy'>

/** The title asked about (web components/CopyToServerDialog.tsx). */
const asked = createStore<{ server: string; item: Titled } | null>(null)

/** "Download to the server…": what a linked server has of it and this one doesn't (admins). */
export const copyActions = (server: string, item: Titled): MenuAction[] =>
  item.can_copy ? [{ label: 'Download to the server…', icon: HardDriveDownload, onSelect: () => asked.set({ server, item }), group: true }] : []

/** What linked servers give of an item and this one lacks, kept up to date while it downloads. */
function useCopyPlan(server: string, id: number) {
  const { apiFor } = useServers()
  const api = apiFor(server)
  const [plan, setPlan] = useState<Schemas['CopyPlan'] | null>(null)
  const [error, setError] = useState('')
  const latest = useRef(0)
  const load = useCallback(async () => {
    const call = ++latest.current
    try {
      const found = await unwrap(api.GET('/api/v1/items/{id}/copy', { params: { path: { id } } }))
      if (call === latest.current) setPlan(found)
    } catch (e) {
      if (call === latest.current) setError((e as Error).message)
    }
  }, [api, id])
  useEffect(() => {
    void load()
    return () => void latest.current++
  }, [load])
  useServerEvents((event) => {
    if (event.server === server && event.type === 'download.linked') void load()
  }, null)
  return { plan, error, load }
}

const useServerName = (server: string) => useServers().inUse.find((s) => s.key === server)?.name || 'the server'

/** The title page's button, then its progress. */
export function CopyToServerButton({ server, item }: { server: string; item: Titled }) {
  const name = useServerName(server)
  const { plan } = useCopyPlan(server, item.id)
  return <Button large label={copyLabel(name, plan?.current)} icon={<HardDriveDownload size={px(16)} color={colors.foreground} />} onPress={() => asked.set({ server, item })} />
}

/** Mounted once in the shell. No Downloads page on a TV: pause, retry and cancel are here. */
export function CopyToServer() {
  const which = asked.use()
  return which ? (
    <ServerScope server={which.server}>
      <Sheet key={`${which.server}:${which.item.id}`} server={which.server} item={which.item} />
    </ServerScope>
  ) : null
}

function Sheet({ server, item }: { server: string; item: Titled }) {
  const { api } = useSession()
  const theme = useTheme()
  const name = useServerName(server)
  const { plan, error, load } = useCopyPlan(server, item.id)
  const [library, setLibrary] = useState('')
  const [saving, setSaving] = useState(false)
  const close = () => asked.set(null)
  const target = plan?.libraries.find((l) => String(l.id) === library) ?? plan?.libraries[0]
  const current = plan?.current
  const act = (call: Promise<unknown>) => void call.then(load, failed)
  const at = current && { params: { path: { id: current.id } } }
  const muted = [type.bodySm, { color: colors.muted }]

  async function start() {
    if (!target) return
    setSaving(true)
    try {
      await unwrap(api.POST('/api/v1/items/{id}/copy', { params: { path: { id: item.id } }, body: { library_id: target.id } }))
      notice.set({ text: `${item.title} is downloading to ${name}.`, tone: 'success' })
      close()
    } catch (e) {
      failed(e as Error)
      setSaving(false)
    }
  }

  return (
    <Dialog open onClose={close} title={`Download to ${name}`} description={`${item.title} then plays from ${name}, even when the other server is off or no longer linked.`}>
      <View style={{ gap: space[5] }}>
        {error ? <ErrorText>{error}</ErrorText> : !plan ? <Text style={muted}>Looking at what’s missing…</Text> : null}
        {current && at && (
          <View style={{ gap: space[3] }}>
            <Text style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>{current.title}</Text>
            <View style={{ height: px(4), borderRadius: px(2), backgroundColor: theme.border, overflow: 'hidden' }}>
              <View style={{ height: '100%', width: `${current.size ? (current.received / current.size) * 100 : 0}%`, backgroundColor: theme.accent }} />
            </View>
            <Text style={[type.bodySm, { color: current.state === 'failed' ? colors.danger : colors.muted }]}>{copyStatus(current)}</Text>
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              {['queued', 'running', 'waiting'].includes(current.state) && <Button label="Pause" autoFocus onPress={() => act(unwrap(api.POST('/api/v1/linked-copies/{id}/pause', at)))} />}
              {['paused', 'failed'].includes(current.state) && <Button label={current.state === 'paused' ? 'Resume' : 'Retry'} autoFocus onPress={() => act(unwrap(api.POST('/api/v1/linked-copies/{id}/resume', at)))} />}
              <Button ghost label="Cancel the download" onPress={() => act(unwrap(api.DELETE('/api/v1/linked-copies/{id}', at)))} />
            </View>
          </View>
        )}
        {plan && plan.files > 0 && (
          <View style={{ gap: space[4] }}>
            <Text style={[type.body, { color: colors.foreground }]}>{copyPlanLine(plan, item.kind)}</Text>
            {plan.libraries.length > 1 && <Select label="Library" minWidth={px(240)} value={String(target!.id)} options={plan.libraries.map((l) => ({ value: String(l.id), label: l.name }))} onChange={setLibrary} />}
            <Text style={muted}>{target ? `Goes to ${target.name}${target.folder ? ` / ${target.folder}` : ''}, named like your other downloads.` : 'Add a library of this kind with a folder first, in the server’s settings: that’s where the files go.'}</Text>
          </View>
        )}
        {plan && !plan.files && !current && <Text style={muted}>Nothing is missing here.</Text>}
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          {plan && plan.files > 0 && target && <Button primary autoFocus={!current} label="Download" disabled={saving} onPress={() => void start()} />}
          <Button ghost autoFocus={!!plan && !current && !(plan.files > 0 && target)} label="Close" onPress={close} />
        </View>
      </View>
    </Dialog>
  )
}
