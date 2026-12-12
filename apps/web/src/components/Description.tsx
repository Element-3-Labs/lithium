import { useLayoutEffect, useRef, useState } from 'react'
import { usePhone } from '@/lib/phone'

/**
 * A title's description on two lines, with "more" at the end of the second line when it runs longer
 * ("less" closes it again). The button floats at the bottom right of the text: the `::before` spacer,
 * as tall as the text less one line, pushes it down to the last line shown (the flex parent gives the
 * paragraph the definite height that `100%` needs). Phones show it whole: they scroll down to read it anyway.
 */
export function Description({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const phone = usePhone()
  const whole = phone || open
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || whole) return
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1)
    check()
    const resized = new ResizeObserver(check)
    resized.observe(el)
    return () => resized.disconnect()
  }, [text, whole])
  return (
    <div className="flex max-w-[68ch]">
      <p ref={ref} className={`text-lg leading-relaxed text-foreground/90 before:float-right before:-mb-[1lh] before:h-full before:content-[''] ${whole ? '' : 'line-clamp-2'}`}>
        {!phone && (long || open) && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="float-right clear-both ml-2 font-medium text-foreground underline underline-offset-4 hover:text-primary">
            {open ? 'less' : 'more'}
          </button>
        )}
        {text}
      </p>
    </div>
  )
}
