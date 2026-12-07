import { clean } from './text'

export const NAME_MAX = 40

/** One sponsor in GitHub's GraphQL API (a User or an Organization). */
export type Sponsor = { login: string; name: string | null; avatarUrl: string; url: string }
/** lifetimeReceivedSponsorshipValues: what each sponsor has given in all, one-time and monthly. */
export type LifetimeValue = { amountInCents: number; sponsor: Sponsor | null }
/** sponsorshipsAsMaintainer, private ones included: each sponsorship's privacy and start. */
export type Sponsorship = { privacyLevel: 'PUBLIC' | 'PRIVATE'; createdAt: string; sponsorEntity: { login: string } | null }

export type Supporter = { name: string; login: string; avatar: string; url: string }
/** What the site shows: names in rank order and a count of private sponsors. Never an amount. */
export type Board = { supporters: Supporter[]; private: number }

/**
 * Public sponsors, highest lifetime total first; equal totals rank whoever sponsored first higher.
 * A sponsor with any private sponsorship is only counted. `hidden` holds logins a maintainer took off the board.
 */
export function rankBoard(values: LifetimeValue[], sponsorships: Sponsorship[], hidden: ReadonlySet<string>): Board {
  const isPrivate = new Set<string>()
  const since = new Map<string, string>()
  for (const s of sponsorships) {
    const login = s.sponsorEntity?.login
    if (!login) continue
    if (s.privacyLevel !== 'PUBLIC') isPrivate.add(login)
    const first = since.get(login)
    if (!first || s.createdAt < first) since.set(login, s.createdAt)
  }

  let privateCount = 0
  const listed: (Supporter & { total: number; since: string })[] = []
  for (const v of values) {
    // No sponsor: a deleted or hidden account; nothing to show or count.
    if (!v.sponsor || !(v.amountInCents > 0) || hidden.has(v.sponsor.login)) continue
    const { login } = v.sponsor
    // Only a login seen as public is listed; one missing from the sponsorships is kept private, to be safe.
    if (isPrivate.has(login) || !since.has(login)) {
      privateCount++
      continue
    }
    // Names are written by sponsors on GitHub; check them before showing them.
    const name = [...clean(v.sponsor.name)].slice(0, NAME_MAX).join('') || login
    listed.push({ name, login, avatar: v.sponsor.avatarUrl, url: v.sponsor.url, total: v.amountInCents, since: since.get(login)! })
  }
  listed.sort((a, b) => b.total - a.total || a.since.localeCompare(b.since))
  return { supporters: listed.map(({ name, login, avatar, url }) => ({ name, login, avatar, url })), private: privateCount }
}

/** HIDDEN_SPONSORS: GitHub logins separated by commas, spaces or new lines. */
export const hiddenLogins = (value: string | undefined) => new Set((value ?? '').split(/[\s,]+/).filter(Boolean))
