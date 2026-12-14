import { Cast, Clapperboard, RotateCcw, Server, Shuffle, SlidersHorizontal, SkipBack } from 'lucide-react'
import type { MenuAction } from '@/components/ItemMenu'

/** One copy to play: on a server the person is signed in to, or on a linked one. */
export type PlayCopy = { label: string; best: boolean; reachable: boolean; /** On a linked server: always listed, so the title says where it plays from. */ linked?: boolean; play: () => void }

/** What the title page can offer besides Play; each row shows only when given. */
export type PlayMenu = {
  fromStart?: (() => void) | null
  /** Shows and seasons. */
  firstEpisode?: (() => void) | null
  randomEpisode?: (() => void) | null
  copies: PlayCopy[]
  playWith?: (() => void) | null
  /** The title is kept on this device (it plays from there by default): play the server's file instead. */
  fromServer?: (() => void) | null
  playOn?: (() => void) | null
  trailer?: (() => void) | null
}

/** The ways to play behind the Play button's ▾ (and its long press), in groups. */
export function playMenu(m: PlayMenu): MenuAction[] {
  const groups: MenuAction[][] = [
    [
      ...(m.fromStart ? [{ label: 'From the start', icon: RotateCcw, onSelect: m.fromStart }] : []),
      ...(m.firstEpisode ? [{ label: 'From the first episode', icon: SkipBack, onSelect: m.firstEpisode }] : []),
      ...(m.randomEpisode ? [{ label: 'A random episode', icon: Shuffle, onSelect: m.randomEpisode }] : []),
    ],
    // Copies when there is a choice, or one is on a linked server (where it plays from).
    m.copies.length > 1 || m.copies.some((c) => c.linked)
      ? m.copies.map((c) => ({
          label: `Play from ${c.label}${c.best ? ' (default)' : ''}${c.reachable ? '' : ' (not reachable now)'}`,
          icon: Server,
          onSelect: c.play,
          disabled: !c.reachable,
        }))
      : [],
    [
      ...(m.playWith ? [{ label: 'Play with…', icon: SlidersHorizontal, onSelect: m.playWith }] : []),
      ...(m.fromServer ? [{ label: 'Play from the server, not this device', icon: Server, onSelect: m.fromServer }] : []),
    ],
    [
      ...(m.playOn ? [{ label: 'Play on…', icon: Cast, onSelect: m.playOn }] : []),
      ...(m.trailer ? [{ label: 'Watch trailer', icon: Clapperboard, onSelect: m.trailer }] : []),
    ],
  ]
  return groups.filter((g) => g.length).flatMap((g) => g.map((a, i) => (i === 0 ? { ...a, group: true } : a)))
}
