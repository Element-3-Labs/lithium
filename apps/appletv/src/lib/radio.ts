import type { Schemas } from '@lithium/api-client'

type Item = Pick<Schemas['Item'], 'kind' | 'country' | 'genres'>

/** Why a station can't play (web lib/radio.ts): tvOS plays http streams too, so only a stream that fails. */
export const STATION_PROBLEM = 'This station can’t play right now.'

/** Under a station's name in the bar: its country and first two genres (a restored queue's station may lack them). */
export const stationLine = (item: Item) => [item.country, ...(item.genres ?? []).slice(0, 2)].filter(Boolean).join(' · ')

/** Under a radio library's tile (web StationTile): a station's country, or "Radio" for a radio of music, then two genres. */
export const stationCaption = (item: Item) => [item.kind === 'mix' ? 'Radio' : item.country, ...(item.genres ?? []).slice(0, 2)].filter(Boolean).join(' · ')

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/**
 * The count under a library's name (web pages/libraries/[server]/[id].tsx): a radio library's stations
 * and radios ("2 stations · 1 radio") while nothing narrows it, else what was found, its stations or its items.
 */
export function libraryCount({ radio, narrowed, total, stations, mixes }: { radio: boolean; narrowed: boolean; total: number; stations: number; mixes: number }) {
  if (radio && !narrowed && mixes) return [stations && count(stations, 'station', 'stations'), count(mixes, 'radio', 'radios')].filter(Boolean).join(' · ')
  return narrowed ? `${total.toLocaleString('en-US')} found` : radio ? count(total, 'station', 'stations') : `${total.toLocaleString('en-US')} items`
}
