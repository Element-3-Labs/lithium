import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useState } from 'react'
import { toast } from 'sonner'
import RequestCover from '@/components/RequestCover'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { RequestKind } from '@/lib/requests'
import { api } from '@/lib/servers'

type Candidate = Schemas['RequestCandidate']

/** Confirms the title and takes an optional message for the admins. */
export default function RequestDialog({
  server,
  kind,
  candidate,
  direct,
  onClose,
  onSent,
}: {
  server: string
  kind: RequestKind
  candidate: Pick<Candidate, 'provider_id' | 'title' | 'year' | 'artist' | 'overview' | 'poster_url'>
  direct: boolean
  onClose: () => void
  onSent: (request: Schemas['TitleRequest']) => void
}) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function send() {
    setSending(true)
    setError('')
    try {
      const request = await unwrap(
        api(server).POST('/api/v1/requests', { body: { kind, provider_id: candidate.provider_id, message: message.trim() || undefined } }),
      )
      toast.success(
        request.state === 'pending' ? `${request.title} requested. You’ll see the answer here.` : `${request.title} added. Lithium is looking for it.`,
      )
      onSent(request)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{direct ? 'Add' : 'Request'} {candidate.title}</DialogTitle>
          <DialogDescription>{direct ? 'It goes on the wanted list and downloads when found.' : 'An admin of the server sees your request and answers it.'}</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-5">
          <RequestCover url={candidate.poster_url} kind={kind} className="w-24" />
          <div className="min-w-0">
            <p className="font-medium">
              {candidate.title} {candidate.year && <span className="font-normal text-muted-foreground">{candidate.year}</span>}
            </p>
            {candidate.artist && <p className="text-sm text-muted-foreground">{candidate.artist}</p>}
            {candidate.overview && <p className="mt-2 line-clamp-4 text-sm text-muted-foreground">{candidate.overview}</p>}
          </div>
        </div>
        <form
          id="request-form"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <Label htmlFor="request-message">
            Message <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <textarea
            id="request-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder={direct ? 'A note for the record' : 'Why you’d like it, which version…'}
            className="rounded-md border bg-transparent px-3 py-2 text-base md:text-sm"
          />
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="request-form" disabled={sending}>
            {direct ? 'Add' : 'Send request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
