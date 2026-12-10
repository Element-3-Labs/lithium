import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Button, Dialog } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { useServers } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Alert, SwitchRow } from './Settings'

/** "123 456": easier to read out and type on a remote. */
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

/**
 * web components/LinkDeviceDialog.tsx: hands this TV's servers to another device. Each chosen server
 * gives that device its own sign-in, and one of them holds the bundle under a code for 10 minutes.
 */
export function LinkDeviceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { inUse, apiFor } = useServers()
  const theme = useTheme()
  const [chosen, setChosen] = useState<string[]>([])
  const [link, setLink] = useState<{ code: string; address: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setChosen(inUse.map((s) => s.key))
    setLink(null)
    setError('')
    // Fresh choices each time the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function create() {
    setBusy(true)
    setError('')
    try {
      const picked = inUse.filter((s) => chosen.includes(s.key))
      // Each server signs the other device in on its own, so either device can be signed out alone.
      const bundle: Schemas['LinkedServer'][] = await Promise.all(
        picked.map(async (server) => {
          try {
            const { token } = await unwrap(apiFor(server.key).POST('/api/v1/me/devices', { body: { name: 'Linked device' } }))
            return { url: server.url, name: server.name, key: server.key, token }
          } catch (e) {
            // Servers from before device linking don't know this request.
            if ((e as ApiError).status === 404 || (e as ApiError).status === 405) throw new Error(`${server.name || 'A server'} needs an update before it can link devices.`)
            throw e
          }
        }),
      )
      let lastError: unknown
      for (const holder of picked) {
        try {
          const { code } = await unwrap(apiFor(holder.key).POST('/api/v1/links', { body: { servers: bundle } }))
          setLink({ code, address: holder.url })
          return
        } catch (e) {
          lastError = e
        }
      }
      throw lastError
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Link a device"
      description={link ? 'On the other device, open Lithium and choose “From another device”. Then enter:' : 'Give another device your servers, without signing in on it. It gets its own sign-in on each server, which you can remove later in Devices.'}
    >
      {link ? (
        <View style={{ gap: space[5] }}>
          <View style={{ borderRadius: radius.lg, backgroundColor: theme.surfaceRaised, padding: space[5] }}>
            <Text style={[type.bodySm, { color: colors.muted }]}>Server address</Text>
            <Text selectable style={[type.body, { marginTop: space[1], fontSize: px(18), fontWeight: '500', color: colors.foreground }]}>
              {link.address.replace(/^https?:\/\//, '')}
            </Text>
            <Text style={[type.bodySm, { marginTop: space[4], color: colors.muted }]}>Code</Text>
            <Text accessibilityLabel={`Code ${link.code.split('').join(' ')}`} style={{ marginTop: space[1], fontFamily: 'Menlo', fontSize: px(36), fontWeight: '600', letterSpacing: px(7), color: colors.foreground }}>
              {spaced(link.code)}
            </Text>
          </View>
          <Text style={[type.bodySm, { color: colors.muted }]}>The code works once, for 10 minutes.</Text>
        </View>
      ) : (
        <View style={{ gap: space[2] }}>
          {inUse.map((server) => (
            <View key={server.key} style={{ borderRadius: radius.lg, backgroundColor: theme.surface, paddingHorizontal: space[5], paddingVertical: space[3] }}>
              <SwitchRow
                title={server.name || 'Lithium server'}
                hint={server.url.replace(/^https?:\/\//, '')}
                on={chosen.includes(server.key)}
                onChange={(on) => setChosen((list) => (on ? [...list, server.key] : list.filter((k) => k !== server.key)))}
              />
            </View>
          ))}
        </View>
      )}
      <Alert>{error}</Alert>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        {link ? <Button primary autoFocus label="Done" onPress={onClose} /> : <Button primary label={busy ? 'Preparing…' : 'Show a code'} disabled={busy || chosen.length === 0} onPress={() => void create()} />}
      </View>
    </Dialog>
  )
}
