import { Fragment, useRef, useState } from 'react'
import { isMac } from '@/components/CommandPalette'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { isDesktop } from '@/lib/desktop'
import { type Device, shortcutsFor, shortcutsOpen } from '@/lib/shortcuts'
import { isTv, onTv } from '@/lib/tv'
import { canListen } from '@/lib/voice'

const currentDevice = (): Device => ({ tv: isTv(), desktop: isDesktop, mac: isMac(), voice: canListen(), palette: !onTv() })

/** The keyboard and remote shortcuts this device has, from the profile menu. */
export default function ShortcutsDialog() {
  const open = shortcutsOpen.use()
  const opener = useRef<Element | null>(null)
  const [was, setWas] = useState(open)
  const [device, setDevice] = useState<Device | null>(null)
  if (open !== was) {
    setWas(open)
    if (open) {
      opener.current = open.opener
      setDevice(currentDevice())
    }
  }
  const groups = device ? shortcutsFor(device) : []

  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && shortcutsOpen.set(null)}>
      <DialogContent
        className="flex max-h-[85dvh] flex-col p-8 sm:max-w-2xl"
        onCloseAutoFocus={(e) => {
          const target = opener.current
          if (target instanceof HTMLElement && target.isConnected) {
            e.preventDefault()
            target.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-xl">Keyboard shortcuts</DialogTitle>
          <DialogDescription>{device?.tv ? 'What the remote’s buttons do here.' : 'The keys that work on this device.'}</DialogDescription>
        </DialogHeader>
        {/* Focusable, so arrow keys and a remote scroll it. */}
        <div data-arrival tabIndex={0} className="-mx-2 flex flex-col gap-8 overflow-y-auto rounded-md px-2 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
          {groups.map(({ group, items }) => (
            <section key={group} aria-label={group} className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold">{group}</h3>
              <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-2.5 text-sm">
                {items.map((s) => (
                  <Fragment key={`${s.hold}${s.does}`}>
                    <dt className="text-muted-foreground">{s.does}</dt>
                    <dd className="flex flex-wrap items-baseline justify-end gap-1.5 text-right">
                      {s.hold && <span className="text-xs text-muted-foreground">Hold</span>}
                      {s.keys.map((key, i) => (
                        <Fragment key={key}>
                          {i > 0 && <span className="text-xs text-muted-foreground">or</span>}
                          <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-sans text-xs whitespace-nowrap text-foreground">{key}</kbd>
                        </Fragment>
                      ))}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
