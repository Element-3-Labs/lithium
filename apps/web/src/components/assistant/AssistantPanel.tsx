import { actionLabel, type AssistantAction, type AssistantAnswer, applyChange, changeDetails, isChange } from '@lithium/core'
import { Mic, RotateCcw, SendHorizontal, Sparkles, Square, X } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import PosterTile from '@/components/PosterTile'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useDragToClose } from '@/hooks/useSwipe'
import { ask, assistantInfo, assistantOpen, cancelAsking, conversation, newConversation, runAction, thinking } from '@/lib/assistant'
import { useNav } from '@/lib/nav'
import { activeKey, api } from '@/lib/servers'
import { keyboardOrRemote } from '@/lib/shortcuts'
import { isTv, onTv } from '@/lib/tv'
import { canDictate, dictate, NOTHING_MS, SILENCE_MS } from '@/lib/voice'
import { cn } from '@/lib/utils'

/** A keyboard to type on: not a TV, not a touch-only phone or tablet. */
export const canType = () => !onTv() && !matchMedia('(hover: none) and (pointer: coarse)').matches

/**
 * The assistant's panel: the conversation, each answer as words, rows of tiles and buttons that act
 * only when pressed. Typed on devices with a keyboard (and phones that can't listen), spoken elsewhere.
 */
export default function AssistantPanel() {
  const open = assistantOpen.use()
  const info = assistantInfo.use()
  const { exchanges } = conversation.use()
  const busy = thinking.use()
  const navigate = useNav()
  const typing = canType() || !canDictate()
  const [text, setText] = useState('')
  const [heard, setHeard] = useState<string | null>(null)
  const listening = useRef<{ stop(): Promise<string>; cancel(): void } | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const sheet = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const dragToClose = useDragToClose(sheet, () => assistantOpen.set(false))
  const location = useLocation()
  const model = info?.models.find((m) => m.id === info.effective)?.name

  // A page opened from an answer closes the panel (by its path: pages rewrite their own address in place).
  const at = useRef(location.pathname)
  useEffect(() => {
    if (at.current !== location.pathname) assistantOpen.set(false)
    at.current = location.pathname
  }, [location.pathname])

  const clearTimers = () => timers.current.splice(0).forEach(clearTimeout)
  function stopListening(act: boolean) {
    clearTimers()
    const now = listening.current
    listening.current = null
    if (!now) return
    if (!act) {
      now.cancel()
      return setHeard(null)
    }
    void now.stop().then((words) => {
      setHeard(null)
      if (words.trim()) void ask(words, { spoken: true })
    })
  }
  /** Listens until the person stops talking, then asks. */
  function listen() {
    if (listening.current) return stopListening(true)
    const handle = dictate((words) => {
      setHeard(words)
      clearTimers()
      if (words.trim()) timers.current.push(setTimeout(() => stopListening(true), SILENCE_MS))
    })
    if (!handle) return void toast('The microphone is busy.')
    listening.current = handle
    setHeard('')
    timers.current.push(setTimeout(() => stopListening(false), NOTHING_MS))
  }
  useEffect(() => {
    if (!open) stopListening(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stops when the panel closes
  }, [open])

  // A new answer: keys and remotes land on its first tile, else its first button.
  const answered = exchanges.filter((e) => e.answer || e.error).length
  useEffect(() => {
    if (!open || !answered || !keyboardOrRemote() || (typing && !isTv())) return
    requestAnimationFrame(() => {
      const last = list.current?.querySelector('[data-exchange]:last-of-type')
      last?.querySelector<HTMLElement>('[data-media], a, button')?.focus()
    })
  }, [answered, open, typing])
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })
  }, [exchanges.length, answered])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!text.trim() || busy) return
    void ask(text)
    setText('')
  }

  return (
    <Dialog open={open} onOpenChange={(value) => assistantOpen.set(value)}>
      <DialogContent
        showCloseButton={false}
        ref={sheet}
        aria-describedby="assistant-model"
        className="flex h-[calc(100dvh-8rem)] max-h-[64rem] flex-col gap-0 overflow-hidden rounded-xl bg-surface p-0 [--sheet-from:translateY(100dvh)] data-[state=closed]:animate-[sheet-out_250ms_cubic-bezier(0.4,0,1,1)] data-[state=open]:animate-[sheet-in_400ms_cubic-bezier(0.32,0.72,0,1)] sm:top-0 sm:right-0 sm:left-auto sm:h-dvh sm:max-h-none sm:max-w-xl sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-y-0 sm:border-r-0 sm:[--sheet-from:translateX(100%)] floating:sm:top-3 floating:sm:right-3 floating:sm:h-[calc(100dvh-1.5rem)] floating:sm:rounded-xl floating:sm:border"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (typing) field.current?.focus()
          else if (!exchanges.length) listen()
          else sheet.current?.querySelector<HTMLElement>('[data-arrival]')?.focus()
        }}
        onCloseAutoFocus={(event) => {
          const button = document.querySelector<HTMLElement>('[data-assistant-button]')
          if (!button) return
          event.preventDefault()
          button.focus()
        }}
      >
        <div {...dragToClose} className="flex touch-none items-start gap-3 border-b border-border px-5 pt-5 pb-4 pointer-coarse:pt-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div aria-hidden className="mx-auto hidden h-1 w-10 rounded-full bg-muted-foreground/40 pointer-coarse:block" />
            <DialogTitle className="flex items-center gap-2 text-xl">
              <Sparkles className="size-5 text-primary" aria-hidden /> Assistant
            </DialogTitle>
            <DialogDescription id="assistant-model">{model ? `Answered by ${model}` : 'Ask for something to watch or listen to.'}</DialogDescription>
          </div>
          {exchanges.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => (cancelAsking(), newConversation())}>
              <RotateCcw /> New conversation
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => assistantOpen.set(false)}>
            <X />
          </Button>
        </div>

        <p className="sr-only" aria-live="polite">
          {busy ? 'Thinking…' : (exchanges.at(-1)?.answer?.reply ?? exchanges.at(-1)?.error ?? '')}
        </p>
        <div ref={list} className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
          {!exchanges.length && (
            <div className="flex flex-col gap-2 text-muted-foreground">
              <p>Try:</p>
              <ul className="flex flex-col gap-1.5">
                {['A horror movie for tonight', 'Make a playlist of calm jazz', 'Something we can all watch together', 'What is this show about?'].map((idea) => (
                  <li key={idea}>
                    <button type="button" data-arrival={idea.startsWith('A horror') || undefined} className="cursor-pointer rounded-md px-2 py-1 text-left text-foreground outline-none hover:bg-surface-raised focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-[var(--ring)]" onClick={() => void ask(idea)}>
                      “{idea}”
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {exchanges.map((exchange, i) => (
            <div key={i} data-exchange className="flex flex-col gap-3">
              <p className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-surface-raised px-4 py-2 text-foreground">{exchange.question}</p>
              {exchange.answer && <Answer answer={exchange.answer} onAct={(action) => void runAction(action, exchange.answer!.sections.flatMap((s) => s.items), conversationServer(), navigate).catch((e: Error) => toast.error(e.message))} />}
              {exchange.error && (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-destructive">{exchange.error}</p>
                  <Button variant="secondary" size="sm" onClick={() => void ask(exchange.question)}>
                    Try again
                  </Button>
                </div>
              )}
            </div>
          ))}
          {busy && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Sparkles className="size-4 animate-pulse text-primary motion-reduce:animate-none" aria-hidden /> Thinking…
            </p>
          )}
          {heard !== null && <p className="self-end text-muted-foreground italic">{heard || 'Listening…'}</p>}
        </div>

        <form onSubmit={submit} className="flex items-end gap-2 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {typing && (
            <textarea
              ref={field}
              data-arrival
              rows={1}
              value={text}
              aria-label="Ask the assistant"
              placeholder="Ask for something to watch, a playlist, a request…"
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
              }}
              className="max-h-40 min-h-11 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2.5 outline-none focus-visible:border-[var(--ring)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40 field-sizing-content"
            />
          )}
          {canDictate() && (
            <Button type="button" variant={heard !== null ? 'default' : 'secondary'} size={typing ? 'icon' : 'lg'} className={cn(typing ? 'size-11' : 'flex-1')} data-arrival={!typing || undefined} aria-pressed={heard !== null} aria-label={heard !== null ? 'Stop listening' : 'Speak'} onClick={listen}>
              {heard !== null ? <Square /> : <Mic />}
              {!typing && (heard !== null ? 'Listening… press to stop' : 'Speak')}
            </Button>
          )}
          {typing && (
            <Button type="submit" size="icon" className="size-11" aria-label="Send" disabled={!text.trim() || busy}>
              <SendHorizontal />
            </Button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}

const conversationServer = () => conversation.get().server || activeKey() || ''

function Answer({ answer, onAct }: { answer: AssistantAnswer; onAct: (action: AssistantAnswer['actions'][number]) => void }) {
  const server = conversationServer()
  const buttons = answer.actions.filter((a) => !isChange(a))
  const changes = answer.actions.filter(isChange)
  return (
    <div className="flex flex-col gap-4">
      {answer.reply && <p className="whitespace-pre-line text-foreground">{answer.reply}</p>}
      {answer.sections.map((section, i) => (
        <section key={i} aria-label={section.title} className="flex flex-col gap-2">
          {section.title && <h3 className="font-medium">{section.title}</h3>}
          <div data-nav-row className="-mx-5 flex gap-4 overflow-x-auto px-5 py-4">
            {section.items.map((item) => (
              <div key={item.id} className="w-32 flex-none has-[[data-shape=square]]:w-40 has-[[data-shape=wide]]:w-56">
                <PosterTile item={item} server={server} />
              </div>
            ))}
          </div>
        </section>
      ))}
      {buttons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {buttons.map((action, i) => (
            <Button key={i} variant={i === 0 ? 'default' : 'secondary'} size="sm" onClick={() => onAct(action)}>
              {actionLabel(action)}
            </Button>
          ))}
        </div>
      )}
      {changes.map((action, i) => (
        <ChangeCard key={i} action={action} server={server} />
      ))}
    </div>
  )
}

type ChangeState = { step: 'waiting' | 'applying' | 'applied' | 'cancelled' } | { step: 'failed'; error: string }

/**
 * A change an admin's assistant prepared (deleting, settings, users): what it does and what it
 * sends, made only when Apply is pressed.
 */
// shortcut: the card's outcome lives in the card; reopened, the panel offers Apply again (the server refuses what's gone). Keep it in the exchange if that confuses.
function ChangeCard({ action, server }: { action: AssistantAction; server: string }) {
  const [state, setState] = useState<ChangeState>({ step: 'waiting' })
  const [first, ...fields] = changeDetails(action)
  async function apply() {
    setState({ step: 'applying' })
    try {
      await applyChange(api(server), action)
      setState({ step: 'applied' })
    } catch (e) {
      setState({ step: 'failed', error: (e as Error).message })
    }
  }
  const open = state.step === 'waiting' || state.step === 'applying' || state.step === 'failed'
  return (
    <section aria-label={actionLabel(action)} data-change className="flex flex-col gap-3 rounded-lg border border-border bg-surface-raised p-4">
      <div className="flex flex-col gap-1">
        <p className="font-medium text-foreground">{actionLabel(action)}</p>
        <p className="text-sm text-muted-foreground">Waits for you: nothing changes until you press Apply.</p>
      </div>
      <dl className="flex flex-col gap-0.5 font-mono text-xs break-all text-muted-foreground">
        <dt className="sr-only">Sends</dt>
        <dd className="text-foreground">{first}</dd>
        {fields.map((line, i) => (
          <dd key={i}>{line}</dd>
        ))}
      </dl>
      {state.step === 'failed' && <p className="text-sm text-destructive">{state.error}</p>}
      {open ? (
        <div className="flex gap-2">
          <Button size="sm" disabled={state.step === 'applying'} onClick={() => void apply()}>
            {state.step === 'applying' ? 'Applying…' : state.step === 'failed' ? 'Try again' : 'Apply'}
          </Button>
          <Button size="sm" variant="secondary" disabled={state.step === 'applying'} onClick={() => setState({ step: 'cancelled' })}>
            Cancel
          </Button>
        </div>
      ) : (
        <p role="status" className={cn('text-sm', state.step === 'applied' ? 'text-success' : 'text-muted-foreground')}>
          {state.step === 'applied' ? 'Applied.' : 'Cancelled: nothing changed.'}
        </p>
      )}
    </section>
  )
}
