import { Check, LoaderCircle } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import type { SaveState } from '@/hooks/useSaving'
import { cn } from '@/lib/utils'

const LABEL = { saving: 'Saving…', saved: 'Saved' } as const

/**
 * A submit button that reads "Saving…" then "Saved" (see `useSaving`). It is never natively
 * disabled: a disabled button drops the keyboard or remote focus, so it uses aria-disabled and
 * ignores clicks instead. The labels share one grid cell, so the button keeps its width.
 */
export default function SaveButton({ state, disabled, onClick, className, children = 'Save', ...props }: ComponentProps<typeof Button> & { state: SaveState }) {
  const busy = state === 'saving'
  const off = disabled || busy
  return (
    <>
      <Button
        type="submit"
        {...props}
        aria-disabled={off || undefined}
        aria-busy={busy || undefined}
        className={cn(off && 'cursor-not-allowed', busy && 'cursor-progress', disabled && state === 'idle' && 'opacity-50', className)}
        onClick={(e) => {
          if (off) e.preventDefault()
          else onClick?.(e)
        }}
      >
        <span className="grid place-items-center *:col-start-1 *:row-start-1 *:inline-flex *:items-center *:gap-2">
          <span className={cn(state !== 'idle' && 'invisible')}>{children}</span>
          {/* Holds the width of the longest state label without adding its text to the page. */}
          <span aria-hidden className="invisible before:content-['Saving…']">
            <LoaderCircle />
          </span>
          {state !== 'idle' && (
            <span>
              {busy ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Check aria-hidden />}
              {LABEL[state]}
            </span>
          )}
        </span>
      </Button>
      <span role="status" className="sr-only">
        {state === 'idle' ? '' : LABEL[state]}
      </span>
    </>
  )
}
