import { publicAddress, shareLink } from '@lithium/core'
import { QrCode } from 'lucide-react-native'
import { useEffect } from 'react'
import { Text } from 'react-native'
import { useServers } from '@/lib/session'
import { createStore } from '@/lib/store'
import { colors, type } from '@/theme'
import type { MenuAction } from './ItemMenu'
import { QrLink } from './QrLink'
import { Dialog } from './ui'

/** Each server's address, by key: menus are built outside React (web components/ShareLinkDialog.tsx). */
const addresses = createStore<Record<string, string>>({})
const shown = createStore<{ title: string; link: string } | null>(null)

/** "Share link…": the page's link as a QR code, for a phone. None when the server can't be reached from outside. */
export function linkActions(key: string, path: string, title: string, group = true): MenuAction[] {
  const address = publicAddress(addresses.get()[key] ?? '')
  if (!address) return []
  const link = shareLink(address, path)
  return [{ label: 'Share link…', icon: QrCode, group, onSelect: () => shown.set({ title, link }) }]
}

/** Mounted once in the shell. */
export function ShareLink() {
  const { all } = useServers()
  useEffect(() => addresses.set(Object.fromEntries(all.map((s) => [s.key, s.url]))), [all])
  const which = shown.use()
  return (
    <Dialog open={!!which} onClose={() => shown.set(null)} title={`Share ${which?.title ?? ''}`}>
      <Text style={[type.body, { color: colors.muted }]}>Scan it with a phone: it opens in the Lithium app, or in the browser.</Text>
      {which && <QrLink url={which.link} label="The link" />}
    </Dialog>
  )
}
