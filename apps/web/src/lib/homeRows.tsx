import { plural } from '@lithium/core'
import type { ComponentProps } from 'react'
import type PosterTile from '@/components/PosterTile'
import ViewerBadges from '@/components/ViewerBadges'
import { mergeAvailable, mergeNext, mergeRecent, mergeRediscover, mergeTop, type ServerHome } from '@/lib/home'
import { episodeCode } from '@/lib/overview'
import { api } from '@/lib/servers'
import { childRef, type Source, titleRef } from '@/lib/titles'

export const HOME_SECTIONS = ['available', 'top', 'listened', 'recent', 'next', 'rediscover'] as const
export type HomeSection = (typeof HOME_SECTIONS)[number]
/** A Home row with a page of its own (`/home/<row>`): its sections, and Continue watching. */
export type HomeRow = HomeSection | 'continue'
export const ROW_TITLES: Record<HomeRow, string> = {
  available: 'Now available',
  continue: 'Continue watching',
  next: 'New episodes for you',
  top: 'Top watched',
  listened: 'Top listened',
  recent: 'Recently added',
  rediscover: 'Rediscover',
}

/** A tile of a Home section: its title, where it came from, and how its tile shows it. */
export type SectionTile = Source & { request_id?: number; tile: Partial<ComponentProps<typeof PosterTile>> }

/** A Home section's titles merged from every server, at most `limit`, each with its tile's caption and badges. */
export function sectionTiles(section: HomeSection, homes: ServerHome[], limit: number): SectionTile[] {
  switch (section) {
    case 'available':
      return mergeAvailable(homes, limit).map((row) => ({ ...row, tile: { subtitle: 'You asked for it' } }))
    case 'next':
      return mergeNext(homes, limit).map(({ server, item, episode, season }) => ({
        server,
        item,
        tile: { reference: childRef(titleRef(item, server), season, episode.index_number ?? undefined), subtitle: `${episodeCode(season, episode.index_number)} · ${episode.title}` },
      }))
    case 'top':
    case 'listened':
      return mergeTop(homes, limit, section).map(({ server, item, badges, viewers }) => ({
        server,
        item,
        tile: { showProgress: false, badges: <ViewerBadges badges={badges} viewers={viewers} verb={section === 'listened' ? 'Played' : undefined} /> },
      }))
    case 'recent':
      return mergeRecent(homes, limit).map(({ server, item, new_episodes }) => ({ server, item, tile: { subtitle: new_episodes ? plural(new_episodes, 'new episode') : undefined } }))
    case 'rediscover':
      return mergeRediscover(homes, limit).map((row) => ({ ...row, tile: {} }))
  }
}

/** Tells their servers these arrived titles were seen: they leave "Now available" for good. */
export function markSeen(rows: { server: string; request_id: number }[]) {
  for (const r of rows) void api(r.server).POST('/api/v1/requests/{id}/seen', { params: { path: { id: r.request_id } } })
}
