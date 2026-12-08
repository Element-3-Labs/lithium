import { createContext, type ReactNode, useContext } from 'react'
import { View } from 'react-native'
import { layout, space } from '@/theme'
import { useMain } from './Page'

/** The width tiles are drawn at here: a row's 10rem, or a grid's column. PosterTile reads it. */
export const TileWidth = createContext(layout.rowTile)
export const useTileWidth = () => useContext(TileWidth)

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
  const { tile, gap } = useGridColumns(columnWidth)
  return (
    <TileWidth.Provider value={tile}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap }}>
        {children.map((child, i) => (
          <View key={i} style={{ width: tile }}>
            {child}
          </View>
        ))}
      </View>
    </TileWidth.Provider>
  )
}
