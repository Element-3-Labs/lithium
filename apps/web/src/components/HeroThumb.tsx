import { type Ref, useImperativeHandle } from 'react'
import { useHeroTile } from '@/hooks/useHeroPoster'
import { ServerImg } from '@/lib/image'

export type HeroThumbHandle = { claim: () => void }

/** An episode thumbnail that moves into the episode's page when its row is opened. */
export default function HeroThumb({ id, server, src, ref }: { id: string; server: string; src: string; ref?: Ref<HeroThumbHandle> }) {
  const { named, claim } = useHeroTile(id)
  useImperativeHandle(ref, () => ({ claim }))
  return <ServerImg server={server} src={src} width={160} alt="" className="hidden aspect-video w-40 rounded-md object-cover sm:block" loading="lazy" style={named ? { viewTransitionName: 'poster' } : undefined} />
}
