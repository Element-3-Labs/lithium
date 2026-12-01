import type { ReactNode } from 'react'

/** Tiles in a grid (an artist's albums, a show's seasons), the same in a library and on Discover. */
export default function AlbumGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">{children}</div>
}
