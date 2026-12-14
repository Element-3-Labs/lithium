import { type FeedbackIssue, TEXT_MAX, TITLE_MAX } from '@lithium/core'
import { Check, ShieldCheck } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { buildReport } from '@/lib/diagnostics'
import { session } from '@/lib/session'
import { feedbackOpen, feedbackPlatform, sendFeedback, serverDiagnostics } from '@/lib/feedback'

const fresh = () => ({ title: '', description: '', what: '', email: '' })

/** "Request a feature" and "Declare an issue": the website's form, sent from the app to the team. */
export default function FeedbackDialog() {
  const open = feedbackOpen.use()
  const [form, setForm] = useState(fresh)
  const set = (patch: Partial<ReturnType<typeof fresh>>) => setForm((f) => ({ ...f, ...patch }))
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  /** Sent: true, or the GitHub issue the message became. */
  const [sent, setSent] = useState<false | true | FeedbackIssue>(false)
  const [github, setGithub] = useState(true)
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
      setForm({ ...fresh(), email: session.user.get()?.email ?? '' })
      setError('')
      setSent(false)
      setGithub(true)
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
    const fields: Record<string, string> = kind === 'feature' ? { title: form.title, description: form.description } : { what: form.what, platform: feedbackPlatform(), version: __APP_VERSION__ }
    const result = await sendFeedback({ kind, ...fields, email: form.email, github, ...(kind === 'issue' && includeReport && report && { diagnostics: report }) })
    setSending(false)
    if ('error' in result) setError(result.error)
    else setSent(result.issue ?? true)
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
            {sent !== true && (
              <p className="flex flex-col items-center gap-1">
                <a href={sent.url} target="_blank" rel="noopener" className="font-medium text-primary underline underline-offset-4">
                  Follow it on GitHub: #{sent.number}
                </a>
                <span className="text-xs break-all text-muted-foreground">{sent.url.replace('https://', '')}</span>
              </p>
            )}
            <Button className="mt-3" variant="secondary" autoFocus onClick={() => feedbackOpen.set(null)}>
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle className="text-2xl">{kind === 'feature' ? 'Request a feature' : 'Declare an issue'}</DialogTitle>
              <DialogDescription>
                {kind === 'feature' ? 'Tell us what you’d like Lithium to do. It goes straight to the team.' : 'Something not working? Tell us what happened. Your device and app version are sent with it.'}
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
                  <Textarea id="fb-description" required maxLength={TEXT_MAX} rows={5} value={form.description} onChange={(e) => set({ description: e.target.value })} />
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-2">
                <Label htmlFor="fb-what">What happened?</Label>
                <Textarea id="fb-what" ref={first} data-arrival required maxLength={TEXT_MAX} rows={4} value={form.what} onChange={(e) => set({ what: e.target.value })} />
              </div>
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

            {kind === 'issue' && (
              <p className="flex gap-3 rounded-xl bg-surface-raised p-4 text-sm leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <span>
                  <strong className="font-medium text-foreground">No private data is published online.</strong> Your email and the diagnostics are stored securely, and only the Lithium team can read them.
                </span>
              </p>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <Switch id="fb-github" checked={github} onCheckedChange={setGithub} aria-describedby="fb-github-note" />
                <Label htmlFor="fb-github">Post it on GitHub</Label>
              </div>
              <p id="fb-github-note" className="text-sm text-muted-foreground">
                {!github
                  ? 'Only the team will see it.'
                  : kind === 'feature'
                    ? 'What you wrote becomes a public GitHub issue you can follow. Your email never does.'
                    : 'What you wrote, your device and app version become a public GitHub issue you can follow. Your email never does, and of the diagnostics only the app and server versions.'}
              </p>
            </div>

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
