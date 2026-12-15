import { Sparkles } from 'lucide-react'
import { useEffect } from 'react'
import { assistantButton, assistantInfo, assistantOpen, assistantReady, loadAssistant, thinking } from '@/lib/assistant'
import { casting } from '@/lib/cast'
import { queue } from '@/lib/queue'
import { controlling } from '@/lib/remote'
import { servers } from '@/lib/servers'
import { cn } from '@/lib/utils'

/**
 * The assistant's floating button, bottom right: above the tab bar, and above the player bar while
 * one shows. While an answer is prepared, a ring turns around it (pulses, with reduced motion).
 */
export default function AssistantButton() {
  const shown = assistantButton.use()
  assistantInfo.use()
  const busy = thinking.use()
  const open = assistantOpen.use()
  // Every store read on every render (a short-circuit would skip hooks and break React's hook order).
  const music = queue.use()
  const cast = casting.use()
  const held = controlling.use()
  const bar = !!music || !!cast || !!held
  const signedIn = servers.use()
  useEffect(() => void loadAssistant(), [signedIn])
  if (!shown || !assistantReady()) return null
  return (
    <button
      type="button"
      data-assistant-button
      aria-label={busy ? 'Assistant: answering…' : 'Ask the assistant'}
      aria-expanded={open}
      title={`Ask the assistant (${/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘I' : 'Ctrl+I'})`}
      onClick={() => assistantOpen.set(!open)}
      className={cn(
        'fixed right-4 z-40 grid size-14 cursor-pointer place-items-center rounded-full bg-surface-raised text-foreground shadow-lg ring-1 ring-border transition-[bottom,transform] duration-300 outline-none hover:scale-105 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] focus-visible:outline-solid sm:right-6',
        bar ? 'bottom-[calc(var(--dock)+var(--dock-pad)+5.5rem)] floating:bottom-[calc(var(--dock)+var(--dock-pad)+7rem)]' : 'bottom-[calc(var(--dock)+var(--dock-pad)+1rem)]',
      )}
    >
      <Sparkles className="size-6 text-primary" aria-hidden />
      {busy && (
        <svg data-ring aria-hidden viewBox="0 0 64 64" className="pointer-events-none absolute -inset-1.5 size-[calc(100%+0.75rem)] animate-spin [animation-duration:1.2s] motion-reduce:animate-pulse">
          <circle cx="32" cy="32" r="30" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-primary" strokeDasharray="60 130" />
        </svg>
      )}
    </button>
  )
}
