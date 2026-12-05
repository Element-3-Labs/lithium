import * as React from 'react'
import { Mic } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canDictate, dictate } from '@/lib/voice'

/** The field's text with what was heard after it (a space between), cut to the field's maximum length. */
export function withHeard(before: string, heard: string, maxLength?: number) {
  const words = heard.trim()
  const text = !words ? before : before && !/\s$/.test(before) ? `${before} ${words}` : before + words
  return maxLength != null && maxLength >= 0 ? text.slice(0, maxLength) : text
}

/** Sets the field's value as typing would, so the page's onChange sees it. */
function setValue(field: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

const isHoldKey = (key: string) => key === 'Enter' || key === ' '

/** A multi-line text field; where the device can recognize speech, a mic inside it: hold it and speak. */
export function Textarea({ className, ref, ...props }: React.ComponentProps<'textarea'>) {
  const field = React.useRef<HTMLTextAreaElement | null>(null)
  const [listening, setListening] = React.useState(false)
  const held = React.useRef<{ before: string; heard: string; handle: { stop(): Promise<string>; cancel(): void } } | null>(null)
  const withMic = canDictate() && !props.disabled && !props.readOnly

  const start = () => {
    const el = field.current
    if (!el || held.current) return
    const before = el.value
    const handle = dictate((heard) => {
      if (held.current?.handle !== handle) return
      held.current.heard = heard
      setValue(el, withHeard(before, heard, el.maxLength))
    })
    if (!handle) return
    held.current = { before, heard: '', handle }
    setListening(true)
  }

  const stop = async () => {
    const now = held.current
    const el = field.current
    if (!now || !el) return
    held.current = null
    setListening(false)
    const heard = (await now.handle.stop()) || now.heard
    setValue(el, withHeard(now.before, heard, el.maxLength))
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }

  const cancel = () => {
    const now = held.current
    if (!now) return
    held.current = null
    setListening(false)
    now.handle.cancel()
    if (field.current) setValue(field.current, now.before)
  }

  // Escape cancels; taken before anything else sees it (a dialog would close on it).
  React.useEffect(() => {
    if (!listening) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      cancel()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [listening])

  // Gone while listening (the dialog closed): stop hearing.
  React.useEffect(() => () => held.current?.handle.cancel(), [])

  const textarea = (
    <textarea
      data-slot="textarea"
      ref={(el) => {
        field.current = el
        if (typeof ref === 'function') ref(el)
        else if (ref) ref.current = el
      }}
      className={cn(
        'placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input w-full min-w-0 rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
        withMic && 'pr-11',
        className,
      )}
      {...props}
    />
  )
  if (!withMic) return textarea

  return (
    <div className="relative">
      {textarea}
      <button
        type="button"
        aria-label="Hold to dictate"
        aria-pressed={listening}
        title="Hold to dictate"
        className={cn(
          'absolute right-1.5 bottom-2.5 inline-flex size-8 touch-none items-center justify-center rounded-md text-muted-foreground transition-colors select-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          listening && 'bg-primary/15 text-primary hover:bg-primary/15 hover:text-primary motion-safe:animate-pulse',
        )}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          start()
        }}
        onPointerUp={() => void stop()}
        onPointerCancel={() => void stop()}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (!isHoldKey(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) start()
        }}
        onKeyUp={(event) => {
          if (!isHoldKey(event.key)) return
          event.preventDefault()
          void stop()
        }}
        onBlur={() => void stop()}
      >
        <Mic className="size-4" aria-hidden />
      </button>
      <span className="sr-only" aria-live="polite">
        {listening ? 'Listening…' : ''}
      </span>
    </div>
  )
}
