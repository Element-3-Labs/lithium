import { createContext, type ReactNode, useContext, useState } from 'react'
import { TVFocusGuideView, View, type ViewInstance } from 'react-native'
import { layout, space } from '@/theme'
import { useMain } from './Page'

/** The width tiles are drawn at here: a row's 10rem, or a grid's column. PosterTile reads it. */
export const TileWidth = createContext(layout.rowTile)
export const useTileWidth = () => useContext(TileWidth)
/** In a row, every tile is a poster's height (web Row: square tiles w-60, wide ones 26.667rem): set by Row. */
export const TileHeight = createContext<number | null>(null)
/** A tile's width for its shape (`aspect`, width / height): the row's height times it, else the grid's or row's width. */
export function useTileSize(aspect: number) {
  const width = useTileWidth()
  const height = useContext(TileHeight)
  return height ? height * aspect : width
}

/** `grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6` across the main column: its columns and their width. */
export function useGridColumns(min = layout.gridTile) {
  const { width, pad } = useMain()
  const inner = width - 2 * pad
  const gap = space[6]
  const columns = Math.max(1, Math.floor((inner + gap) / (min + gap)))
  return { columns, tile: (inner - (columns - 1) * gap) / columns, gap }
}

/** Tiles in the web's auto-fill grid; `rowGap` is gap-y-8 (rows) or gap-y-10 (libraries, people); `columnWidth` the minimum (9.5rem; playlists 10rem). */
export function Grid({ children, rowGap = space[8], columnWidth }: { children: ReactNode[]; rowGap?: number; columnWidth?: number }) {
  const { tile, gap, columns } = useGridColumns(columnWidth)
  const [last, setLast] = useState<ViewInstance | null>(null)
  // The last row's empty cells send Down to its last tile: tvOS only looks straight down, so it wouldn't move.
  const empty = children.length > columns ? (columns - (children.length % columns)) % columns : 0
  return (
    <TileWidth.Provider value={tile}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap }}>
        {children.map((child, i) => (
          <View key={i} ref={i === children.length - 1 ? setLast : undefined} collapsable={false} style={{ width: tile }}>
            {child}
          </View>
        ))}
        {empty > 0 && <TVFocusGuideView destinations={last ? [last] : []} style={{ width: empty * tile + (empty - 1) * gap }} />}
      </View>
    </TileWidth.Provider>
  )
}
