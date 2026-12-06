import { Bot } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { agentActivity, remoteActivity, remoteNotice, setAgentControl, useAgentControl } from '@/lib/agentControl'

/** How long the chip stays after an agent's last command. */
const SHOWN_MS = 10_000

/** Agent control on this device, and the chip that says an agent is using the app (with a way to stop it). */
export default function AgentControl() {
  useAgentControl()
  const activity = agentActivity.use()
  // Another of this person's apps acted here: a brief notice, not the agent chip.
  const remote = remoteActivity.use()
  useEffect(() => {
    if (remote) toast(remoteNotice(remote.by, remote.message), { id: 'remote-control' })
  }, [remote?.at])
  const [, tick] = useState(0)
  useEffect(() => {
    if (!activity) return
    const timer = setTimeout(() => tick((n) => n + 1), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [activity?.at])
  if (!activity || Date.now() - activity.at >= SHOWN_MS) return null
  // At the top, centred on the page: the player and its bar stay clear along the bottom.
  return (
    <div role="status" aria-live="polite" className="fixed top-3 left-1/2 z-50 flex max-w-[min(90vw,28rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-surface-raised py-1.5 pr-1.5 pl-4 shadow-lg ring-1 ring-border lg:left-[calc(50%+7.25rem)]">
      <Bot className="size-4 flex-none text-primary" aria-hidden="true" />
      <span className="min-w-0 truncate text-sm">
        An agent is using this app <span className="text-muted-foreground">· {activity.by}</span>
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="rounded-full"
        onClick={() => {
          setAgentControl(false)
          agentActivity.set(null)
          toast('Agents can no longer control this app. Turn it back on in Settings → Devices.')
        }}
      >
        Stop
      </Button>
    </div>
  )
}
