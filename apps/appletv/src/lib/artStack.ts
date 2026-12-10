/**
 * Who features what, newest last (web hooks/useArtworkTheme.ts): screens, the player and focused tiles
 * stack their artwork; the newest still there shows, whatever order they close in.
 */
export type Held<A> = { owner: object; art: A | null }[]

/** `owner` features `art` now (on top, once). */
export const claimed = <A>(held: Held<A>, owner: object, art: A | null): Held<A> => [...held.filter((h) => h.owner !== owner), { owner, art }]

/** `owner` stops featuring: what was under it shows again. */
export const released = <A>(held: Held<A>, owner: object): Held<A> => (held.some((h) => h.owner === owner) ? held.filter((h) => h.owner !== owner) : held)
