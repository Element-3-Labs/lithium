import { PLATFORMS, TEXT_MAX, TITLE_MAX, VERSION_MAX } from '@lithium/core'
import { Check } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { buildReport } from '@/lib/diagnostics'
import { feedbackOpen, feedbackPlatform, sendFeedback, serverDiagnostics } from '@/lib/feedback'

const textarea = 'rounded-md border bg-transparent px-3 py-2 text-base md:text-sm'
const optional = <span className="font-normal text-muted-foreground">(optional)</span>
const fresh = () => ({ title: '', description: '', what: '', steps: '', platform: feedbackPlatform() as string, version: __APP_VERSION__, email: '' })

/** "Request a feature" and "Declare an issue": the website's form, sent from the app to the team. */
export default function FeedbackDialog() {
  const open = feedbackOpen.use()
  const [form, setForm] = useState(fresh)
  const set = (patch: Partial<ReturnType<typeof fresh>>) => setForm((f) => ({ ...f, ...patch }))
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [includeReport, setIncludeReport] = useState(true)
  const [showReport, setShowReport] = useState(false)
  /** Built when the dialog opens (then again with the servers' answers): what "See what's sent" shows is what's sent. */
  const [report, setReport] = useState<Record<string, unknown> | null>(null)
  const first = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const opener = useRef<Element | null>(null)

  const [was, setWas] = useState(open)
  if (open !== was) {
    setWas(open)
    if (open) {
      opener.current = open.opener
      setForm(fresh())
      setError('')
      setSent(false)
      setIncludeReport(true)
      setShowReport(false)
      setReport(open.kind === 'issue' ? buildReport() : null)
    }
  }
  useEffect(() => {
    if (open?.kind !== 'issue') return
    let current = true
    void serverDiagnostics().then((answers) => current && setReport(buildReport(answers)))
    return () => void (current = false)
  }, [open])
  const kind = open?.kind ?? was?.kind ?? 'feature'

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSending(true)
    setError('')
    const fields: Record<string, string> = kind === 'feature' ? { title: form.title, description: form.description } : { what: form.what, steps: form.steps, platform: form.platform, version: form.version }
    const failed = await sendFeedback({ kind, ...fields, email: form.email, ...(kind === 'issue' && includeReport && report && { diagnostics: report }) })
    setSending(false)
    if (failed) setError(failed)
    else setSent(true)
  }

  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && feedbackOpen.set(null)}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-8 sm:max-w-lg"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          first.current?.focus()
        }}
        onCloseAutoFocus={(e) => {
          const target = opener.current
          if (target instanceof HTMLElement && target.isConnected) {
            e.preventDefault()
            target.focus()
          }
        }}
      >
        {sent ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
            <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground">
              <Check className="size-6" />
            </span>
            <DialogTitle className="text-xl">Thanks, it reached the team</DialogTitle>
            <DialogDescription>If you left your email, we’ll get back to you.</DialogDescription>
            <Button className="mt-3" variant="secondary" autoFocus onClick={() => feedbackOpen.set(null)}>
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle className="text-2xl">{kind === 'feature' ? 'Request a feature' : 'Declare an issue'}</DialogTitle>
              <DialogDescription>
                {kind === 'feature' ? 'Tell us what you’d like Lithium to do. It goes straight to the team.' : 'Something not working? Tell us what happened and where.'}
              </DialogDescription>
            </DialogHeader>

            {kind === 'feature' ? (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="fb-title">Title</Label>
                  <Input id="fb-title" ref={first} data-arrival required maxLength={TITLE_MAX} placeholder="Lyrics while a song plays" value={form.title} onChange={(e) => set({ title: e.target.value })} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="fb-description">What would it do for you?</Label>
                  <textarea id="fb-description" required maxLength={TEXT_MAX} rows={5} className={textarea} value={form.description} onChange={(e) => set({ description: e.target.value })} />
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="fb-what">What happened?</Label>
                  <textarea id="fb-what" ref={first} data-arrival required maxLength={TEXT_MAX} rows={4} className={textarea} value={form.what} onChange={(e) => set({ what: e.target.value })} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="fb-steps">How can we see it too? {optional}</Label>
                  <textarea id="fb-steps" maxLength={TEXT_MAX} rows={3} placeholder="1. Open… 2. Play…" className={textarea} value={form.steps} onChange={(e) => set({ steps: e.target.value })} />
                </div>
                <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="fb-platform">Where?</Label>
                    <Select value={form.platform} onValueChange={(platform) => set({ platform })} required>
                      <SelectTrigger id="fb-platform" className="w-full">
                        <SelectValue placeholder="Choose…" />
                      </SelectTrigger>
                      <SelectContent>
                        {PLATFORMS.map((p) => (
                          <SelectItem key={p} value={p}>
                            {p}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="fb-version">Version {optional}</Label>
                    <Input id="fb-version" maxLength={VERSION_MAX} value={form.version} onChange={(e) => set({ version: e.target.value })} />
                  </div>
                </div>
              </>
            )}

            <div className="flex flex-col gap-2">
              <Label htmlFor="fb-email">
                Your email <span className="font-normal text-muted-foreground">(optional, if you’d like an answer)</span>
              </Label>
              <Input id="fb-email" type="email" maxLength={254} autoComplete="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
            </div>

            {kind === 'issue' && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Switch id="fb-diagnostics" checked={includeReport} onCheckedChange={setIncludeReport} />
                  <Label htmlFor="fb-diagnostics">Include diagnostics</Label>
                  <Button type="button" variant="link" className="h-auto px-1 py-0" aria-expanded={showReport} aria-controls="fb-report" onClick={() => setShowReport((s) => !s)}>
                    {showReport ? 'Hide what’s sent' : 'See what’s sent'}
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  The app and device, what was playing, your recent pages and buttons, recent errors, and the server’s state. Never passwords or what you typed elsewhere.
                </p>
                {showReport && (
                  <pre id="fb-report" tabIndex={0} aria-label="Diagnostic report" className="max-h-64 overflow-auto rounded-md border bg-surface p-3 text-xs leading-relaxed whitespace-pre-wrap break-all">
                    {JSON.stringify(report, null, 2)}
                  </pre>
                )}
              </div>
            )}

            {error && (
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <DialogFooter className="flex-row flex-wrap items-center gap-3 sm:justify-start">
              <Button type="submit" disabled={sending}>
                {sending ? 'Sending…' : 'Send'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => feedbackOpen.set(null)}>
                Cancel
              </Button>
              <p className="text-xs text-muted-foreground sm:ml-auto">
                Sent to the Lithium team at lithium.stream.
              </p>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
