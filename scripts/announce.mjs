// Posts a published release to Bluesky and Mastodon: its headlines from CHANGELOG.md, the link to
// its changelog and the social preview image. Each network only when its secrets are set; a failure
// is reported, never fatal. An image that can't be uploaded leaves a post without it, reported.
// node scripts/announce.mjs <version>
//   BLUESKY_HANDLE, BLUESKY_APP_PASSWORD   (an app password, never the account's)
//   MASTODON_URL, MASTODON_TOKEN           (a token with write:statuses and write:media only)
//   ANNOUNCE_DRY_RUN=1                     prints the posts, sends nothing
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { changelogNotes } from './updater-json.mjs'

export const LIMITS = { bluesky: 300, mastodon: 500 }
const graphemes = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length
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
export function post(version, lines, limit) {
  const head = `Lithium ${version} is out.`
  const link = changelogUrl(version)
  const build = (n) => [head, '', ...lines.slice(0, n).map((l) => `• ${l}`), ...(n < lines.length ? ['…'] : []), '', link].join('\n')
  for (let n = lines.length; n >= 0; n--) {
    const text = build(n)
    if (graphemes(text) <= limit) return text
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

const NETWORKS = [
  { name: 'Bluesky', key: 'bluesky', secrets: ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD'], send: bluesky },
  { name: 'Mastodon', key: 'mastodon', secrets: ['MASTODON_URL', 'MASTODON_TOKEN'], send: mastodon },
]

/** Posts to each network set up; returns one result line per network. Never throws for a network's failure. */
export async function announce(version, changelog, env, fetch = globalThis.fetch, image = { bytes: readFileSync(IMAGE.path) }) {
  const notes = changelogNotes(version, changelog)
  if (!notes) return [`No changelog section for ${version}: nothing posted.`]
  const lines = headlines(notes)
  const results = []
  for (const n of NETWORKS) {
    const text = post(version, lines, LIMITS[n.key])
    if (env.ANNOUNCE_DRY_RUN) { results.push(`${n.name} (dry run):\n${text}`); continue }
    if (n.secrets.some((s) => !env[s])) { results.push(`${n.name}: skipped, ${n.secrets.join(' and ')} not set.`); continue }
    try {
      results.push(`${n.name}: ${await n.send(text, version, env, fetch, image)}.`)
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
