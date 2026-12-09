import { Radio } from 'lucide-react'
import { ServerImg } from '@/lib/image'

/** A radio's cover: a 2×2 mosaic of its albums' covers (fewer repeat), else a radio. */
export default function Mosaic({ server, albums }: { server: string; albums: number[] }) {
  if (!albums.length) return <Radio className="size-10 text-muted-foreground opacity-60" />
  const four = [0, 1, 2, 3].map((n) => albums[n % albums.length]!)
  return (
    <span className="grid size-full grid-cols-2 grid-rows-2">
      {four.map((id, n) => (
        <ServerImg key={n} server={server} src={`/api/v1/items/${id}/images/poster?v=0`} width="fill" alt="" className="size-full object-cover" loading="lazy" />
      ))}
    </span>
  )
}
