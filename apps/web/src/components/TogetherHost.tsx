import { togetherCode } from '@lithium/core'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useEvents } from '@/lib/events'
import { activeKey } from '@/lib/servers'
import { joinTogether, joinTogetherOpen, onTogetherEvent } from '@/lib/together'

/** Watch together, app-wide: invites, the group's changes, and the "Join a group" dialog. */
export default function TogetherHost() {
  const navigate = useNavigate()
  const open = joinTogetherOpen.use()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function join(typed: string, server: string) {
    const joined = await joinTogether(typed, server)
    await navigate(`/title/s-${encodeURIComponent(joined.server)}-${joined.group.item_id}`)
    toast.success(`Watching ${joined.group.title} together`)
  }

  useEvents((event) => {
    if (event.type === 'together.invite') {
      const { code: invited, title, from } = event.data as { code: string; title: string; from: string }
      toast(`${from} invites you to watch ${title} together`, {
        id: `together-${invited}`,
        duration: 60_000,
        action: { label: 'Join', onClick: () => void join(invited, event.server).catch((e: Error) => toast.error(e.message)) },
      })
      return
    }
    if (onTogetherEvent(event.type, event.data, event.server) === 'ended') toast('The group watching together has ended.')
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const server = activeKey()
    if (!server) return
    setBusy(true)
    setError('')
    try {
      await join(code, server)
      joinTogetherOpen.set(false)
      setCode('')
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => joinTogetherOpen.set(o)}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Join a group</DialogTitle>
            <DialogDescription>Type the code of the group watching together. Whoever started it sees it in their player.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="together-code">Code</Label>
            <Input
              id="together-code"
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              className="font-mono text-lg tracking-widest uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? 'together-error' : undefined}
            />
            {error && (
              <p id="together-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => joinTogetherOpen.set(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || togetherCode(code).length < 6}>
              Join
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
