import { Heart } from 'lucide-react'
import { useRef, useState } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { type Frequency, PRESETS, SPONSORS, sponsorOpen, sponsorUrl } from '@/lib/sponsor'
import { cn } from '@/lib/utils'

const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'one-time', label: 'One time' },
  { value: 'recurring', label: 'Monthly' },
]

/** A choice among radio buttons that look like buttons (the website's Donate form). */
function Choice({ name, value, checked, onChange, children }: { name: string; value: string; checked: boolean; onChange: () => void; children: string }) {
  return (
    <label className="relative">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        className={cn(
          buttonVariants({ variant: 'secondary' }),
          'w-full cursor-pointer px-0 peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ring',
        )}
      >
        {children}
      </span>
    </label>
  )
}

/** Sponsor Lithium: how often and how much, then GitHub Sponsors' checkout in the browser. */
export default function SponsorDialog() {
  const open = sponsorOpen.use()
  const opener = useRef<Element | null>(null)
  const custom = useRef<HTMLInputElement>(null)
  const [frequency, setFrequency] = useState<Frequency>('one-time')
  const [preset, setPreset] = useState<string>('25')
  const [other, setOther] = useState('')
  const [error, setError] = useState('')

  const [was, setWas] = useState(open)
  if (open !== was) {
    setWas(open)
    if (open) {
      opener.current = open.opener
      setFrequency('one-time')
      setPreset('25')
      setOther('')
      setError('')
    }
  }

  const checkout = sponsorUrl(preset === 'other' ? other : preset, frequency)

  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && sponsorOpen.set(null)}>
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
          <DialogTitle>Sponsor Lithium</DialogTitle>
          <DialogDescription>Lithium is free and will stay free. Donations pay for development time, TVs and devices to test on, and app store fees. Give what feels right.</DialogDescription>
        </DialogHeader>

        <fieldset className="mt-2">
          <legend className="mb-3 text-sm font-medium">How often</legend>
          <div className="grid grid-cols-2 gap-2">
            {FREQUENCIES.map((f) => (
              <Choice key={f.value} name="sponsor-frequency" value={f.value} checked={frequency === f.value} onChange={() => setFrequency(f.value)}>
                {f.label}
              </Choice>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-3 text-sm font-medium">Amount, in US dollars</legend>
          <div className="grid grid-cols-5 gap-2">
            {[...PRESETS.map(String), 'other'].map((p) => (
              <Choice
                key={p}
                name="sponsor-amount"
                value={p}
                checked={preset === p}
                onChange={() => {
                  setPreset(p)
                  setError('')
                  if (p === 'other') requestAnimationFrame(() => custom.current?.focus())
                }}
              >
                {p === 'other' ? 'Other' : p}
              </Choice>
            ))}
          </div>
          <Input
            ref={custom}
            className="mt-3"
            inputMode="numeric"
            autoComplete="off"
            placeholder="Other amount"
            aria-label="Other amount, in US dollars"
            aria-invalid={!!error || undefined}
            value={other}
            onChange={(e) => {
              setOther(e.target.value)
              setPreset('other')
              setError('')
            }}
          />
        </fieldset>

        <p role="alert" className="text-sm text-danger empty:hidden">
          {error}
        </p>

        {/* A link: the browser opens the checkout (the desktop app hands outside links to the default browser). */}
        <a
          href={'url' in checkout ? checkout.url : `${SPONSORS}/sponsorships`}
          target="_blank"
          rel="noopener"
          className={cn(buttonVariants({ size: 'lg' }), 'w-full')}
          onClick={(e) => {
            if ('error' in checkout) {
              e.preventDefault()
              setError(checkout.error)
              custom.current?.focus()
              return
            }
            sponsorOpen.set(null)
          }}
        >
          <Heart />
          Continue on GitHub Sponsors
        </a>
        {frequency === 'recurring' && <p className="-mt-2 text-center text-sm text-muted-foreground">Charged every month. Change or cancel it anytime on GitHub.</p>}
        <p className="text-center text-xs text-muted-foreground">
          Donations go through GitHub Sponsors and need a GitHub account. You choose there whether your sponsorship is public or private; amounts are never shown. GitHub takes the payment, so Lithium never sees your card.
        </p>
      </DialogContent>
    </Dialog>
  )
}
