import { useLayoutEffect, useRef, useState } from 'react'
import { usePhone } from '@/lib/phone'

/**
 * The second line's end fades out under "more" (the lines above stay whole). A mask, not a float
 * pushing the button down: WebKit lays a line-clamped box's floats out wrong and hid the text.
 */
const FADE = 'linear-gradient(#000, #000) top / 100% calc(100% - 1lh) no-repeat, linear-gradient(to left, transparent 3.5rem, #000 6rem) bottom / 100% 1lh no-repeat'

/**
 * A title's description on two lines, with "more" at the end of the second line when it runs longer
 * ("less" after the whole text closes it again). Phones show it whole: they scroll down to read it anyway.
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
  const toggle = (label: string, className = '') => (
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`font-medium text-foreground underline underline-offset-4 hover:text-primary ${className}`}>
      {label}
    </button>
  )
  const clamped = !whole && long
  return (
    <div className="relative max-w-[68ch] text-lg leading-relaxed">
      <p ref={ref} className={`text-foreground/90 ${whole ? '' : 'line-clamp-2'}`} style={clamped ? { mask: FADE, WebkitMask: FADE } : undefined}>
        {text}
        {!phone && open && <> {toggle('less')}</>}
      </p>
      {clamped && toggle('more', 'absolute right-0 bottom-0')}
    </div>
  )
}
