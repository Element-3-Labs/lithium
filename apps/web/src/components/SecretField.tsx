import { Check } from 'lucide-react'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/**
 * A key, password, PIN or cookie. Once one is saved it shows as saved (dots and "Saved"), never as
 * an empty box. Replace opens an empty field for a new one; Cancel keeps the saved one; once the
 * page saves (and empties it), it shows as saved again.
 */
export default function SecretField({
  saved,
  value,
  onChange,
  what,
  className,
  ...input
}: {
  saved: boolean
  value: string
  onChange: (value: string) => void
  /** What it is, for screen readers and the Replace button: "TMDB API key". */
  what: string
} & Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'>) {
  const [replacing, setReplacing] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  /** What the person last typed: an empty value they didn't type means the page saved it. */
  const typed = useRef('')
  useEffect(() => {
    if (value === '' && typed.current !== '') setReplacing(false)
    typed.current = value
  }, [value])
  useEffect(() => {
    if (replacing) field.current?.focus()
  }, [replacing])

  if (saved && !replacing) {
    return (
      <div className={cn('flex h-11 min-w-0 items-center gap-3 rounded-md border border-input pr-1 pl-3', className)}>
        <span aria-hidden className="truncate font-mono tracking-widest text-muted-foreground">
          ••••••••••••
        </span>
        <span id={input.id} className="flex flex-none items-center gap-1 text-sm text-success">
          <Check className="size-4" aria-hidden />
          Saved<span className="sr-only">: {what}</span>
        </span>
        <Button type="button" variant="ghost" size="sm" className="ml-auto flex-none" aria-label={`Replace the ${what}`} onClick={() => setReplacing(true)}>
          Replace
        </Button>
      </div>
    )
  }
  return (
    <div className={cn('relative flex min-w-0', className)}>
      <Input
        ref={field}
        type="password"
        autoComplete="new-password"
        spellCheck={false}
        aria-label={input['aria-label'] ?? (input.id ? undefined : what)}
        {...input}
        value={value}
        onChange={(e) => {
          typed.current = e.target.value
          onChange(e.target.value)
        }}
        className={cn('h-11 w-full', saved && 'pr-20')}
      />
      {saved && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="absolute top-1/2 right-1 -translate-y-1/2"
          onClick={() => {
            onChange('')
            setReplacing(false)
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  )
}
