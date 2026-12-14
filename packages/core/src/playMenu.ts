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

/** Which row it is: each app draws its own icon for it. */
export type PlayRowKind = 'start' | 'first' | 'random' | 'copy' | 'with' | 'server' | 'on' | 'trailer'
export type PlayRow = { kind: PlayRowKind; label: string; onSelect: () => void; group?: boolean; disabled?: boolean }

/** The ways to play behind the Play button's ▾ (and its long press), in groups. */
export function playMenu(m: PlayMenu): PlayRow[] {
  const row = (kind: PlayRowKind, label: string, onSelect: (() => void) | null | undefined): PlayRow[] => (onSelect ? [{ kind, label, onSelect }] : [])
  const groups: PlayRow[][] = [
    [...row('start', 'From the start', m.fromStart), ...row('first', 'From the first episode', m.firstEpisode), ...row('random', 'A random episode', m.randomEpisode)],
    // Copies when there is a choice, or one is on a linked server (where it plays from).
    m.copies.length > 1 || m.copies.some((c) => c.linked)
      ? m.copies.map((c) => ({
          kind: 'copy' as const,
          label: `Play from ${c.label}${c.best ? ' (default)' : ''}${c.reachable ? '' : ' (not reachable now)'}`,
          onSelect: c.play,
          disabled: !c.reachable,
        }))
      : [],
    [...row('with', 'Play with…', m.playWith), ...row('server', 'Play from the server, not this device', m.fromServer)],
    [...row('on', 'Play on…', m.playOn), ...row('trailer', 'Watch trailer', m.trailer)],
  ]
  return groups.filter((g) => g.length).flatMap((g) => g.map((a, i) => (i === 0 ? { ...a, group: true } : a)))
}
