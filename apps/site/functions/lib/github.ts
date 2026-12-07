import type { LifetimeValue, Sponsorship } from './board'

export const ORG = 'Element-3-Labs'

const SPONSOR = 'login name avatarUrl url'
const QUERIES = {
  values: `query($org: String!, $after: String) { organization(login: $org) { list: lifetimeReceivedSponsorshipValues(first: 100, after: $after, orderBy: { field: LIFETIME_VALUE, direction: DESC }) {
    pageInfo { hasNextPage endCursor } nodes { amountInCents sponsor { ... on User { ${SPONSOR} } ... on Organization { ${SPONSOR} } } } } } }`,
  sponsorships: `query($org: String!, $after: String) { organization(login: $org) { list: sponsorshipsAsMaintainer(first: 100, after: $after, includePrivate: true, activeOnly: false) {
    pageInfo { hasNextPage endCursor } nodes { privacyLevel createdAt sponsorEntity { ... on User { login } ... on Organization { login } } } } } }`,
}

type Page<T> = { data?: { organization: { list: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] } } | null }; errors?: { message: string }[] }

// shortcut: stops at 20 pages (2,000 sponsors); page further if Lithium ever has more.
async function all<T>(token: string, query: string): Promise<T[]> {
  const out: T[] = []
  let after: string | null = null
  for (let i = 0; i < 20; i++) {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'lithium-site' },
      body: JSON.stringify({ query, variables: { org: ORG, after } }),
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
    const page = (await res.json()) as Page<T>
    const list = page.data?.organization?.list
    if (!list) throw new Error(page.errors?.[0]?.message ?? 'GitHub sent no sponsors')
    out.push(...list.nodes)
    if (!list.pageInfo.hasNextPage) break
    after = list.pageInfo.endCursor
  }
  return out
}

/** The organization's sponsors, read with an owner's token (classic, read:org and read:user). */
export async function readSponsors(token: string | undefined) {
  if (!token) throw new Error('GITHUB_SPONSORS_TOKEN is not set')
  const [values, sponsorships] = await Promise.all([all<LifetimeValue>(token, QUERIES.values), all<Sponsorship>(token, QUERIES.sponsorships)])
  return { values, sponsorships }
}
