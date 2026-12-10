import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import SidebarSettings from '@/components/settings/SidebarSettings'
import { sidebarDialog } from '@/lib/sidebar'

/** "Customize the sidebar", wherever it's asked from (`openSidebarSettings`); closed, the focus goes back to what opened it. */
export default function SidebarDialog() {
  const open = sidebarDialog.use()
  const close = () => sidebarDialog.set(null)
  // Kept past closing: the store is empty by the time the focus goes back.
  const opener = useRef<Element | null>(null)
  if (open) opener.current = open.opener
  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-h-[calc(100dvh-8rem)] overflow-y-auto p-8 sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          const target = opener.current
          if (target instanceof HTMLElement && target.isConnected) {
            event.preventDefault()
            target.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-2xl">Customize the sidebar</DialogTitle>
          <DialogDescription>What it shows, and in which order. It follows you on every device; each profile has its own.</DialogDescription>
        </DialogHeader>
        <SidebarSettings />
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
