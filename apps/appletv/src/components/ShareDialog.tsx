import { SHARE_URL } from '@lithium/core'
import { shareOpen } from '@/lib/shareLithium'
import { QrLink } from './QrLink'
import { Dialog } from './ui'

/**
 * Share Lithium (web components/ShareDialog.tsx): its website's address and QR code, to send from a
 * phone. The web's Copy link and networks' share pages need a browser or a clipboard a TV doesn't have.
 */
export function ShareDialog() {
  const open = shareOpen.use()
  return (
    <Dialog open={open} onClose={() => shareOpen.set(false)} title="Share Lithium" description="Know someone who'd like their own media server? Send them Lithium's website.">
      <QrLink url={SHARE_URL} label="Lithium's website" />
    </Dialog>
  )
}
