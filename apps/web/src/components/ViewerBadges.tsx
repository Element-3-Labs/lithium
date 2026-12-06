import UserAvatar from '@/components/UserAvatar'
import type { Badge } from '@/lib/home'
import { watchedBy } from '@/lib/home'

/** Up to three overlapping avatars of people who watched, then "+N"; one label says it all. */
export default function ViewerBadges({ badges, viewers, verb }: { badges: Badge[]; viewers: number; verb?: string }) {
  const shown = badges.slice(0, 3)
  const more = viewers - shown.length
  if (!shown.length) return null
  return (
    <span className="flex items-center" role="img" aria-label={watchedBy(badges.map((b) => b.name), viewers, verb)}>
      {shown.map((b, i) => (
        <UserAvatar
          key={`${b.server}-${b.name}`}
          name={b.name}
          seed={b.name}
          url={b.avatar_url}
          server={b.server}
          size="xs"
          className={i ? '-ml-1.5 ring-2 ring-black/70' : 'ring-2 ring-black/70'}
        />
      ))}
      {more > 0 && <span className="ml-1 rounded-full bg-black/70 px-1.5 text-[0.65rem] leading-5 font-semibold text-white backdrop-blur-sm">+{more}</span>}
    </span>
  )
}
