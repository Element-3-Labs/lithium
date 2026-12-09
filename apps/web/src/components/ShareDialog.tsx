import { SHARE_TEXT, SHARE_URL, shareLinks } from '@lithium/core'
import { Check, Link2, Share2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { copyText } from '@/lib/clipboard'
import { shareOpen } from '@/lib/shareLithium'
import { cn } from '@/lib/utils'

/** Share Lithium's website: the device's share sheet where it has one, the link, or a network's own share page. */
export default function ShareDialog() {
  const open = shareOpen.use()
  const opener = useRef<Element | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const [was, setWas] = useState(open)
  if (open !== was) {
    setWas(open)
    if (open) {
      opener.current = open.opener
      setCopied(null)
    }
  }
  const native = typeof navigator.share === 'function'

  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && shareOpen.set(null)}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-8 sm:max-w-md"
        onCloseAutoFocus={(e) => {
          const target = opener.current
          if (target instanceof HTMLElement && target.isConnected) {
            e.preventDefault()
            target.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Share Lithium</DialogTitle>
          <DialogDescription>Know someone who'd like their own media server? Send them Lithium's website.</DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input ref={field} readOnly value={SHARE_URL} aria-label="Lithium's website" onFocus={(e) => e.currentTarget.select()} />
          <Button
            variant="secondary"
            onClick={async () => setCopied(await copyText(SHARE_URL, field.current))}
          >
            {copied ? <Check /> : <Link2 />}
            {copied ? 'Copied' : 'Copy link'}
          </Button>
        </div>
        {copied === false && <p className="text-sm text-muted-foreground">Press Ctrl+C (⌘C on a Mac) to copy it.</p>}

        {native && (
          <Button
            onClick={() => {
              navigator.share({ title: 'Lithium', text: SHARE_TEXT, url: SHARE_URL }).then(
                () => shareOpen.set(null),
                () => {}, // Cancelled: the dialog stays.
              )
            }}
          >
            <Share2 />
            Share…
          </Button>
        )}

        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Share on">
          {shareLinks(SHARE_URL, SHARE_TEXT).map((link) => (
            <li key={link.id}>
              {/* Links: the browser opens the network's page (the desktop app hands outside web links to the default browser). */}
              <a href={link.href} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: 'outline' }), 'w-full')}>
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
