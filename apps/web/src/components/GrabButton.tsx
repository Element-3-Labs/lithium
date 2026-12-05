import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export type GrabState = 'idle' | 'busy' | 'added' | 'in-downloads'

/** A release's Grab button: "Adding…" while it's sent, then "Added" for good; "In Downloads" when it already is. */
export default function GrabButton({ state, onClick, primary }: { state: GrabState; onClick: () => void; primary?: boolean }) {
  return (
    <Button type="button" variant={primary && state === 'idle' ? 'default' : 'secondary'} size="sm" disabled={state !== 'idle'} onClick={onClick}>
      {state === 'in-downloads' ? (
        'In Downloads'
      ) : state === 'added' ? (
        <>
          <Check /> Added
        </>
      ) : state === 'busy' ? (
        'Adding…'
      ) : (
        'Grab'
      )}
    </Button>
  )
}

/** Says the release is in Downloads, with a way there. */
export function toastGrabbed(title: string, openDownloads: () => void) {
  toast.success('Added to Downloads', { description: title, action: { label: 'Open Downloads', onClick: openDownloads } })
}
