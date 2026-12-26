import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { askAgain, explanation, localNetwork } from '@/lib/localNetwork'

/**
 * Android 17: why Lithium is about to ask for the local network, before Android's own dialog
 * (`lib/localNetwork.ts`). Continue goes on to it; Not now, or Back, leaves it unasked.
 */
export default function LocalNetworkExplanation() {
  const answer = explanation.use()
  if (!answer) return null
  return (
    <Dialog open onOpenChange={(open) => !open && answer(false)}>
      <DialogContent className="p-8 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl">Find your servers on this network</DialogTitle>
          <DialogDescription>Android asks before an app reaches devices at home. Lithium needs that for servers and Lithium apps on this network; servers on the internet don’t.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => answer(false)}>
            Not now
          </Button>
          <Button onClick={() => answer(true)} autoFocus data-arrival>
            Continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Asks again for the local network, or opens Android's settings once it no longer asks. */
export function AllowLocalNetwork({ arrival, size = 'sm' }: { arrival?: boolean; size?: 'sm' | 'default' }) {
  // Not `disabled` while asking: a disabled button drops the D-pad focus when Android's dialog closes.
  const asking = useRef(false)
  const state = localNetwork.use()
  const run = () => {
    if (asking.current) return
    asking.current = true
    void askAgain().finally(() => (asking.current = false))
  }
  return (
    <Button variant="secondary" size={size} onClick={run} data-arrival={arrival || undefined}>
      {state === 'blocked' ? 'Open Android settings' : 'Allow local network'}
    </Button>
  )
}
