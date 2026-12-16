import { unwrap } from '@lithium/core'
import { History } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { assistantInfo, assistantReady } from '@/lib/assistant'
import { mayUseAi } from '@/lib/aiConsent'
import { api } from '@/lib/servers'

/**
 * "Previously on…": what happened in the show up to where the person is, no further (no spoilers).
 * Shown by the caller when it's been a while; needs the assistant. `item`: the show or its next episode.
 */
export default function RecapButton({ server, item, title, size = 'lg', className }: { server: string; item: number; title: string; size?: 'lg' | 'default'; className?: string }) {
  assistantInfo.use()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [recap, setRecap] = useState<{ text?: string; error?: string } | null>(null)
  if (!assistantReady()) return null
  async function show() {
    try {
      if (!(await mayUseAi(server))) return
    } catch (e) {
      return void toast.error((e as Error).message)
    }
    setOpen(true)
    if (recap?.text) return
    setRecap(null)
    void unwrap(api(server).POST('/api/v1/assistant/recap', { body: { item_id: item, language: navigator.language } }))
      .then((r) => setRecap({ text: r.recap }))
      .catch((e: Error) => setRecap({ error: e.message }))
  }
  return (
    <>
      <Button ref={button} size={size} variant="secondary" className={className} onClick={() => void show()}>
        <History /> Previously on…
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            button.current?.focus()
          }}
        >
          <DialogTitle>Previously on {title}</DialogTitle>
          <DialogDescription>Up to where you are, nothing after.</DialogDescription>
          {!recap ? (
            <p className="animate-pulse text-muted-foreground motion-reduce:animate-none" role="status">
              Writing the recap…
            </p>
          ) : recap.error ? (
            <p className="text-destructive">{recap.error}</p>
          ) : (
            <p className="leading-relaxed whitespace-pre-line">{recap.text}</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
