import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { type ReactNode, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { useTheme } from '@/lib/artwork'
import { DEFAULT_ANNOUNCE, genreChips, genresByCount, isSkipped, PARTS, toggleGenre, toggleLibrary } from '@/lib/newTitles'
import { useSession } from '@/lib/session'
import { colors, radius, space, type, withAlpha } from '@/theme'
import { Muted, SwitchRow } from './Settings'

type Filters = Schemas['Filters']
type Library = Pick<Schemas['Library'], 'id' | 'name'>

/** The genres of `libraries`, most titles first (web `useGenres`). */
export function useGenres(libraries: Library[]): string[] {
  const { api } = useSession()
  const [genres, setGenres] = useState<string[]>([])
  const ids = libraries.map((l) => l.id).join(',')
  useEffect(() => {
    if (!ids) return
    let live = true
    void Promise.all(ids.split(',').map((id) => unwrap(api.GET('/api/v1/libraries/{id}/genres', { params: { path: { id: Number(id) } } })).catch(() => []))).then(
      (lists) => live && setGenres(genresByCount(lists)),
    )
    return () => void (live = false)
  }, [api, ids])
  return genres
}

/**
 * Which new titles are told (web components/settings/NewTitleFilters.tsx, the person's own: channels
 * aren't set up on the TV): libraries, genres to skip, what counts as new.
 */
export function NewTitleFilters({ filters = {}, libraries, genres, disabled, onChange }: { filters?: Filters; libraries: Library[]; genres: string[]; disabled?: boolean; onChange: (filters: Filters) => void }) {
  const chosen = filters.libraries?.length ? filters.libraries : null
  const skipped = filters.skip_genres ?? []
  const announce = filters.announce ?? DEFAULT_ANNOUNCE
  const chips = genreChips(skipped, genres)
  return (
    <View style={{ gap: space[6], opacity: disabled ? 0.5 : 1 }}>
      <Part title="Libraries">
        <SwitchRow small title="Every library" hint="Turn off to choose." on={!chosen} disabled={disabled} onChange={(every) => onChange({ ...filters, libraries: every ? null : libraries.map((l) => l.id) })} />
        {chosen &&
          libraries.map((library) => (
            <View key={library.id} style={{ paddingLeft: space[4] }}>
              <SwitchRow
                small
                title={library.name}
                on={chosen.includes(library.id)}
                // The last one off means none: keep at least one (every library is the switch above).
                disabled={disabled || (chosen.length === 1 && chosen.includes(library.id))}
                onChange={(on) => onChange({ ...filters, libraries: toggleLibrary(chosen, library.id, on) })}
              />
            </View>
          ))}
      </Part>
      <Part title="Genres to skip">
        {chips.length === 0 ? (
          <Muted>No genres yet: they come with the titles’ details.</Muted>
        ) : (
          <View accessibilityLabel="Genres to skip" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {chips.map((genre) => (
              <GenreChip key={genre} genre={genre} skip={isSkipped(skipped, genre)} disabled={disabled} onPress={() => onChange({ ...filters, skip_genres: toggleGenre(skipped, genre) })} />
            ))}
          </View>
        )}
      </Part>
      <Part title="What counts as new">
        {PARTS.map(({ key, label, hint }) => (
          <SwitchRow key={key} small title={label} hint={hint} on={announce[key]} disabled={disabled} onChange={(v) => onChange({ ...filters, announce: { ...announce, [key]: v } })} />
        ))}
      </Part>
    </View>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View accessibilityLabel={title} style={{ gap: space[3] }}>
      <Text style={[type.bodySm, { fontWeight: '500', color: colors.muted }]}>{title}</Text>
      {children}
    </View>
  )
}

/** A genre to skip: struck through on a red tint when skipped (web: `aria-pressed`). */
function GenreChip({ genre, skip, disabled, onPress }: { genre: string; skip: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Focusable accessibilityRole="button" accessibilityLabel={genre} accessibilityState={{ selected: skip, disabled }} disabled={disabled} radius={radius.full} onPress={onPress} style={{ borderRadius: radius.full, borderWidth: 1, borderColor: skip ? withAlpha(colors.danger, 0.4) : theme.border, backgroundColor: skip ? withAlpha(colors.danger, 0.15) : undefined, paddingHorizontal: space[3], paddingVertical: space[1.5] }}>
      {({ focused }) => <Text style={[type.bodySm, { color: skip || focused ? colors.foreground : colors.muted, textDecorationLine: skip ? 'line-through' : 'none', textDecorationColor: withAlpha(colors.danger, 0.7) }]}>{genre}</Text>}
    </Focusable>
  )
}
