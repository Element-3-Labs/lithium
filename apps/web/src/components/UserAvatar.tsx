import { avatarColor, initial } from '@lithium/core'
import { useEffect, useState } from 'react'
import { ServerImg } from '@/lib/image'
import { cn } from '@/lib/utils'

const sizes = { xs: 'size-5 text-[0.6rem]', sm: 'size-8 text-sm', md: 'size-11 text-lg', lg: 'size-20 text-3xl', xl: 'size-32 text-5xl' }

/** A person's photo, or their initial on a colour of their own. Decorative: the name is always shown nearby. */
/** `server`: the key of the server the photo comes from (default: the active one). */
export default function UserAvatar({ name, seed, url = null, size = 'md', server, className }: { name: string; seed: string | number; url?: string | null; size?: keyof typeof sizes; server?: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [url])
  return (
    <span
      className={cn('relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-white select-none', sizes[size], className)}
      style={{ background: avatarColor(seed) }}
      aria-hidden="true"
    >
      {url && !failed ? <ServerImg server={server} src={url} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" onError={() => setFailed(true)} /> : initial(name)}
    </span>
  )
}
