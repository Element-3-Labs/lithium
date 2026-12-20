import type { ReactNode } from 'react'

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8'

/**
 * A titled section (Home, Discover): one scrolling line of posters, or a grid once expanded. `more` is the
 * "Show all" link or toggle, `end` what follows the expanded grid (its next page). Hidden by the caller when empty.
 */
export default function Row({ id, title, tiles, expanded = false, more, end }: { id: string; title: string; tiles: ReactNode[]; expanded?: boolean; more?: ReactNode; end?: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id={id} className="text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        {more}
      </div>
      {expanded ? (
        <div className="flex flex-col gap-8">
          <div className={grid}>{tiles}</div>
          {end}
        </div>
      ) : (
        // Side to side; room above and below for the focus ring and hover zoom.
        // Phones: smaller tiles and gaps, so about three show and the third is cut by the edge, a sign the row scrolls.
        <div data-nav-row className="bleed flex gap-4 overflow-x-auto pt-3 pb-4 sm:gap-6">
          {tiles.map((tile, i) => (
            // One height for every tile (a poster's, 2:3 at 10rem wide, 8rem on phones): square and 16:9 tiles are wider.
            <div key={i} className="w-32 flex-none has-[[data-shape=square]]:w-48 has-[[data-shape=wide]]:w-[21.333rem] sm:w-40 sm:has-[[data-shape=square]]:w-60 sm:has-[[data-shape=wide]]:w-[26.667rem]">
              {tile}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
