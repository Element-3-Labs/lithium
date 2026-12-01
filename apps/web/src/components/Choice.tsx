import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { moveFocus } from '@/lib/spatialNav'
import { cn } from '@/lib/utils'

export type ChoiceOption = { value: string; label: string; disabled?: boolean }

/** Radix items can't have an empty value; `''` (none, default, all) stands in as this. */
const EMPTY = '__none__'

/**
 * A dropdown that works with a keyboard and a TV remote everywhere (OK opens it, arrows pick):
 * native `<select>`s can't be opened from a remote in WebKit. `''` is a valid choice.
 */
export default function Choice({
  id,
  value,
  options,
  onChange,
  placeholder,
  required,
  className,
  'aria-label': label,
}: {
  id?: string
  value: string
  options: ChoiceOption[]
  onChange: (value: string) => void
  placeholder?: string
  required?: boolean
  className?: string
  'aria-label'?: string
}) {
  const known = options.some((o) => o.value === value)
  return (
    <Select value={known ? value || EMPTY : undefined} onValueChange={(v) => onChange(v === EMPTY ? '' : v)} required={required}>
      <SelectTrigger
        id={id}
        aria-label={label}
        className={cn('data-[size=default]:h-11 w-full min-w-44 sm:w-auto', className)}
        // Up and down move on to the next control, so a remote doesn't snag on every dropdown; OK opens it.
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          moveFocus(event.key === 'ArrowDown' ? 'down' : 'up')
        }}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value || EMPTY} value={o.value || EMPTY} disabled={o.disabled}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
