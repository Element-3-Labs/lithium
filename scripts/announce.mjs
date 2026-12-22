// Posts a published release to Bluesky, Mastodon and X: its headlines from CHANGELOG.md, the link to
// its changelog and the social preview image. Each network only when its secrets are set; a failure
// is reported, never fatal. An image that can't be uploaded leaves a post without it, reported.
// node scripts/announce.mjs <version>
//   BLUESKY_HANDLE, BLUESKY_APP_PASSWORD   (an app password, never the account's)
//   MASTODON_URL, MASTODON_TOKEN           (a token with write:statuses and write:media only)
//   X_CLIENT_ID, X_CLIENT_SECRET, X_REFRESH_TOKEN  (OAuth 2.0: the app's client, and the account's refresh
//                                          token; X replaces it on every use, so the new one is saved back
//                                          to the X_REFRESH_TOKEN secret with GH_SECRETS_TOKEN)
//   ANNOUNCE_DRY_RUN=1                     prints the posts, sends nothing
//   ANNOUNCE_ONLY=x                        only these networks (bluesky, mastodon, x; comma-separated): a retry
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { changelogNotes } from './updater-json.mjs'

export const LIMITS = { bluesky: 300, mastodon: 500, x: 280 }
const graphemes = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length
/** X's count: a link is 23, Latin text 1 a character, the rest (•, …, emoji, CJK) 2. */
export function xLength(s) {
  const light = (c) => c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247)
  let n = 0
  for (const part of s.split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(part)) n += 23
    else for (const g of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(part)) n += light(g.segment.codePointAt(0)) ? 1 : 2
  }
  return n
}
const LENGTHS = { x: xLength }
const plain = (s) => s.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

/** The release's headlines: each top-level item's bold lead (or its text), "Fixed" left out. */
export function headlines(notes) {
  const out = []
  let section = ''
  for (const line of notes.split('\n')) {
    if (line.startsWith('### ')) section = line.slice(4).trim()
    else if (line.startsWith('- ') && section !== 'Fixed') {
      const lead = line.match(/^- \*\*(.+?)\*\*/)?.[1] ?? line.slice(2)
      out.push(plain(lead).replace(/[:.]\s*$/, '').trim())
    }
  }
  return out
}

/** The picture each post carries: the same as the repository's social preview. */
export const IMAGE = {
  path: new URL('../assets/social-preview.jpg', import.meta.url),
  type: 'image/jpeg',
  width: 1280,
  height: 640,
  alt: 'Lithium: “Your movies, shows and music. One app to rule them all.” Above the Lithium app’s home page, with its Top watched row of movie posters.',
}

export const changelogUrl = (version) => `https://lithium.stream/changelog/#v${version}`

/** One post: the version, as many whole headlines as fit `limit`, an ellipsis when some are left out, the link. */
export function post(version, lines, limit, length = graphemes) {
  const head = `Lithium ${version} is out.`
  const link = changelogUrl(version)
  const build = (n) => [head, '', ...lines.slice(0, n).map((l) => `• ${l}`), ...(n < lines.length ? ['…'] : []), '', link].join('\n')
  for (let n = lines.length; n >= 0; n--) {
    const text = build(n)
    if (length(text) <= limit) return text
  }
  return `${head}\n\n${link}`
}

async function bluesky(text, version, env, fetch, image) {
  const api = (method, body, jwt, type = 'application/json') =>
    fetch(`https://bsky.social/xrpc/${method}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'content-type': type }), ...(jwt && { authorization: `Bearer ${jwt}` }) },
      body: body && (type === 'application/json' ? JSON.stringify(body) : body),
    }).then(async (r) => {
      if (!r.ok) throw new Error(`${method}: ${r.status} ${(await r.text()).slice(0, 200)}`)
      return r.json()
    })
  const session = await api('com.atproto.server.createSession', { identifier: env.BLUESKY_HANDLE, password: env.BLUESKY_APP_PASSWORD })
  const feed = await api(`app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(session.did)}&limit=30`, null, session.accessJwt)
  if (feed.feed.some((f) => f.post?.record?.text?.includes(changelogUrl(version)))) return 'already posted'
  // A link is clickable only as a facet: its UTF-8 byte range in the text.
  const link = changelogUrl(version)
  const bytes = new TextEncoder()
  const start = bytes.encode(text.slice(0, text.lastIndexOf(link))).length
  let embed
  let note = ''
  try {
    const { blob } = await api('com.atproto.repo.uploadBlob', image.bytes, session.accessJwt, IMAGE.type)
    embed = { $type: 'app.bsky.embed.images', images: [{ image: blob, alt: IMAGE.alt, aspectRatio: { width: IMAGE.width, height: IMAGE.height } }] }
  } catch (e) {
    note = ` without its image (${e.message})`
  }
  await api('com.atproto.repo.createRecord', {
    repo: session.did,
    collection: 'app.bsky.feed.post',
    record: {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: new Date().toISOString(),
      langs: ['en'],
      facets: [{ index: { byteStart: start, byteEnd: start + bytes.encode(link).length }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: link }] }],
      ...(embed && { embed }),
    },
  }, session.accessJwt)
  return `posted${note}`
}

async function mastodon(text, version, env, fetch, image) {
  const base = env.MASTODON_URL.replace(/\/$/, '')
  const auth = { authorization: `Bearer ${env.MASTODON_TOKEN}` }
  let media = []
  let note = ''
  try {
    const form = new FormData()
    form.append('file', new Blob([image.bytes], { type: IMAGE.type }), 'lithium.jpg')
    form.append('description', IMAGE.alt)
    const m = await fetch(`${base}/api/v2/media`, { method: 'POST', headers: auth, body: form })
    if (!m.ok) throw new Error(`media: ${m.status} ${(await m.text()).slice(0, 200)}`)
    media = [(await m.json()).id]
  } catch (e) {
    note = ` without its image (${e.message})`
  }
  const r = await fetch(`${base}/api/v1/statuses`, {
    method: 'POST',
    // The same key on a re-run: Mastodon returns the first post instead of making another.
    headers: { 'content-type': 'application/json', ...auth, 'idempotency-key': `lithium-${version}` },
    body: JSON.stringify({ status: text, visibility: 'public', language: 'en', media_ids: media }),
  })
  if (!r.ok) throw new Error(`statuses: ${r.status} ${(await r.text()).slice(0, 200)}`)
  return `posted${note}`
}

/**
 * X, with OAuth 2.0: the refresh token buys a two-hour access token and a new refresh token, which
 * `saveToken` keeps at once (the old one stops working). The post goes on even if saving fails, said in its result.
 */
async function x(text, version, env, fetch, image, saveToken) {
  const r = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.X_REFRESH_TOKEN, client_id: env.X_CLIENT_ID }),
  })
  const token = await r.json().catch(() => ({}))
  if (!r.ok || !token.access_token) throw new Error(`token: ${r.status} ${token.error ?? ''} (authorize again: node scripts/x-authorize.mjs, docs/RELEASING.md)`)
  let saved = ''
  try {
    await saveToken(token.refresh_token)
  } catch (e) {
    saved = `; its new refresh token wasn't saved (${e.message}): authorize again before the next release`
  }
  const call = async (url, body, json = true) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token.access_token}`, ...(json && { 'content-type': 'application/json' }) },
      body: json ? JSON.stringify(body) : body,
    })
    const answer = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(`${new URL(url).pathname}: ${res.status} ${JSON.stringify(answer).slice(0, 200)}`), { answer })
    return answer
  }
  let media
  let note = ''
  try {
    const form = new FormData()
    form.append('media', new Blob([image.bytes], { type: IMAGE.type }), 'lithium.jpg')
    form.append('media_category', 'tweet_image')
    const id = (await call('https://api.x.com/2/media/upload', form, false)).data.id
    await call('https://api.x.com/2/media/metadata', { id, metadata: { alt_text: { text: IMAGE.alt } } })
    media = { media_ids: [id] }
  } catch (e) {
    note = ` without its image (${e.message})`
  }
  try {
    await call('https://api.x.com/2/tweets', { text, ...(media && { media }) })
  } catch (e) {
    // X refuses a post identical to a recent one: this release was already posted.
    if (/duplicate/i.test(JSON.stringify(e.answer ?? ''))) return `already posted${saved}`
    throw Object.assign(e, { message: e.message + saved })
  }
  return `posted${note}${saved}`
}

/** Keeps X's new refresh token in the repository's secret, for the next release. */
function saveXToken(value, env) {
  if (!env.GH_SECRETS_TOKEN || !env.GITHUB_REPOSITORY) throw new Error('GH_SECRETS_TOKEN or GITHUB_REPOSITORY not set')
  execFileSync('gh', ['secret', 'set', 'X_REFRESH_TOKEN', '--repo', env.GITHUB_REPOSITORY], { input: value, env: { ...process.env, GH_TOKEN: env.GH_SECRETS_TOKEN }, stdio: ['pipe', 'ignore', 'pipe'] })
}

const NETWORKS = [
  { name: 'Bluesky', key: 'bluesky', secrets: ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD'], send: bluesky },
  { name: 'Mastodon', key: 'mastodon', secrets: ['MASTODON_URL', 'MASTODON_TOKEN'], send: mastodon },
  { name: 'X', key: 'x', secrets: ['X_CLIENT_ID', 'X_CLIENT_SECRET', 'X_REFRESH_TOKEN', 'GH_SECRETS_TOKEN'], send: x },
]

/** Posts to each network set up; returns one result line per network. Never throws for a network's failure. */
export async function announce(version, changelog, env, fetch = globalThis.fetch, image = { bytes: readFileSync(IMAGE.path) }, saveToken = (value) => saveXToken(value, env)) {
  const notes = changelogNotes(version, changelog)
  if (!notes) return [`No changelog section for ${version}: nothing posted.`]
  const lines = headlines(notes)
  const only = env.ANNOUNCE_ONLY?.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  const results = []
  for (const n of NETWORKS.filter((n) => !only?.length || only.includes(n.key))) {
    const text = post(version, lines, LIMITS[n.key], LENGTHS[n.key])
    if (env.ANNOUNCE_DRY_RUN) { results.push(`${n.name} (dry run):\n${text}`); continue }
    if (n.secrets.some((s) => !env[s])) { results.push(`${n.name}: skipped, ${n.secrets.join(' and ')} not set.`); continue }
    try {
      results.push(`${n.name}: ${await n.send(text, version, env, fetch, image, saveToken)}.`)
    } catch (e) {
      results.push(`${n.name}: failed, ${e.message}`)
    }
  }
  return results
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = process.argv[2]
  if (!/^\d+\.\d+\.\d+/.test(version ?? '')) {
    console.error('usage: node scripts/announce.mjs <version>')
    process.exit(2)
  }
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
  const results = await announce(version, changelog, process.env)
  console.log(results.join('\n\n'))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Announcements\n\n${results.map((r) => `- ${r.split('\n')[0]}`).join('\n')}\n`)
}
