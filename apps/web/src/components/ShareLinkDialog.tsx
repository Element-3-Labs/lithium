import { publicAddress, shareLink } from '@lithium/core'
import { Link2, QrCode as QrIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { MenuAction } from '@/components/ItemMenu'
import { QrCode } from '@/components/QrCode'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { copyText } from '@/lib/clipboard'
import { entry } from '@/lib/servers'
import { createStore } from '@/lib/store'
import { isTv } from '@/lib/tv'

const shown = createStore<{ title: string; link: string } | null>(null)

/** The link to a page of server `key`, or null when people outside the home can't reach the server. */
export function pageLink(key: string, path: string): string | null {
  const server = entry(key)
  const address = server && publicAddress(server.url || location.origin)
  return address ? shareLink(address, path) : null
}

/** "Copy link" (a TV can't paste elsewhere: "Share link…" shows it as a QR code). None when the server isn't reachable from outside. */
export function linkActions(key: string, path: string, title: string, group = true): MenuAction[] {
  const link = pageLink(key, path)
  if (!link) return []
  if (isTv()) return [{ label: 'Share link…', icon: QrIcon, group, onSelect: () => shown.set({ title, link }) }]
  return [
    {
      label: 'Copy link',
      icon: Link2,
      group,
      onSelect: () => void copyText(link).then((ok) => (ok ? toast.success('Link copied') : toast.error('Couldn’t copy the link', { description: link }))),
    },
  ]
}

/** "Share link…" on a TV: the link as a QR code, for a phone to open the same page (mounted once, in the layout). */
export default function ShareLinkDialog() {
  const which = shown.use()
  return (
    <Dialog open={!!which} onOpenChange={(open) => !open && shown.set(null)}>
      <DialogContent className="flex flex-col items-center p-8 sm:max-w-md">
        <DialogHeader className="self-stretch">
          <DialogTitle className="text-xl">Share {which?.title}</DialogTitle>
          <DialogDescription>Scan it with a phone: it opens in the Lithium app, or in the browser.</DialogDescription>
        </DialogHeader>
        {which && <QrCode text={which.link} label={`QR code of the link to ${which.title}`} />}
        <p className="max-w-full break-all text-center text-sm text-muted-foreground">{which?.link}</p>
      </DialogContent>
    </Dialog>
  )
}
