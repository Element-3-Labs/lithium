// node --test scripts/announce.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { IMAGE, LIMITS, announce, changelogUrl, headlines, post, xLength } from './announce.mjs'
import { changelogNotes } from './updater-json.mjs'

const changelog = `# Changelog

## 1.2.0 — 2027-01-02

### Library
- **One show, one artist:** a show named two ways is now one.
- **Wanted music by artist:** each with their picture.
- Plain item with \`code\` and a [link](https://example.com).
  - a nested item, not a headline

### Fixed
- **Pause** works everywhere.

## 1.1.0 — 2026-12-01

### Library
- **Older:** not this one.
`

const env = { BLUESKY_HANDLE: 'lithium.test', BLUESKY_APP_PASSWORD: 'app', MASTODON_URL: 'https://masto.test/', MASTODON_TOKEN: 'tok' }

/** A fetch that answers each call by its URL, and records them. */
function stub(answers) {
  const calls = []
  const fetch = async (url, init = {}) => {
    calls.push({ url, init })
    const key = Object.keys(answers).find((k) => url.includes(k))
    const [status, body] = key ? answers[key] : [404, {}]
    return { ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) }
  }
  return { fetch, calls }
}
const bsky = (feed = []) => ({
  createSession: [200, { did: 'did:plc:x', accessJwt: 'jwt' }],
  getAuthorFeed: [200, { feed }],
  uploadBlob: [200, { blob: { $type: 'blob', ref: { $link: 'bafy' }, mimeType: 'image/jpeg', size: 3 } }],
  createRecord: [200, { uri: 'at://x' }],
})

test('headlines are the top-level items of the version, Fixed left out', () => {
  const notes = changelogNotes('1.2.0', changelog)
  assert.deepEqual(headlines(notes), ['One show, one artist', 'Wanted music by artist', 'Plain item with code and a link'])
})

test('a post keeps whole headlines, cuts with an ellipsis, and always keeps the link', () => {
  const many = Array.from({ length: 40 }, (_, i) => `Headline number ${i} with some words`)
  for (const limit of Object.values(LIMITS)) {
    const text = post('1.2.0', many, limit)
    assert.ok([...new Intl.Segmenter().segment(text)].length <= limit, `fits ${limit}`)
    assert.ok(text.endsWith(changelogUrl('1.2.0')))
    assert.match(text, /\n…\n/)
    assert.ok(!text.split('\n').some((l) => l.startsWith('• ') && !many.includes(l.slice(2))), 'no headline is cut in the middle')
  }
  assert.doesNotMatch(post('1.2.0', ['Short'], 300), /…/)
})

test('posts to both networks, with a Bluesky link facet on the link', async () => {
  const { fetch, calls } = stub({ ...bsky(), '/api/v2/media': [200, { id: 'm1' }], statuses: [200, { id: '1' }] })
  const results = await announce('1.2.0', changelog, env, fetch)
  assert.deepEqual(results.slice(0, 2), ['Bluesky: posted.', 'Mastodon: posted.'])
  const record = JSON.parse(calls.find((c) => c.url.includes('createRecord')).init.body).record
  const facet = record.facets[0]
  const bytes = new TextEncoder().encode(record.text)
  assert.equal(new TextDecoder().decode(bytes.slice(facet.index.byteStart, facet.index.byteEnd)), changelogUrl('1.2.0'))
  const toot = calls.find((c) => c.url === 'https://masto.test/api/v1/statuses')
  assert.equal(toot.init.headers['idempotency-key'], 'lithium-1.2.0')
  assert.match(JSON.parse(toot.init.body).status, /^Lithium 1\.2\.0 is out\./)
})

test('each post carries the social preview image, with its alt text', async () => {
  const { fetch, calls } = stub({ ...bsky(), '/api/v2/media': [200, { id: 'm1' }], statuses: [200, { id: '1' }] })
  await announce('1.2.0', changelog, env, fetch)
  const blob = calls.find((c) => c.url.includes('uploadBlob'))
  assert.equal(blob.init.headers['content-type'], 'image/jpeg')
  assert.ok(blob.init.body.length > 10_000, 'the real image is sent')
  assert.ok(blob.init.body.length < 1_000_000, 'under Bluesky’s 1 MB limit')
  const { embed } = JSON.parse(calls.find((c) => c.url.includes('createRecord')).init.body).record
  assert.equal(embed.$type, 'app.bsky.embed.images')
  assert.deepEqual(embed.images[0].aspectRatio, { width: 1280, height: 640 })
  assert.equal(embed.images[0].alt, IMAGE.alt)
  const media = calls.find((c) => c.url === 'https://masto.test/api/v2/media')
  assert.equal(media.init.body.get('description'), IMAGE.alt)
  assert.equal(media.init.body.get('file').type, 'image/jpeg')
  assert.deepEqual(JSON.parse(calls.find((c) => c.url.includes('statuses')).init.body).media_ids, ['m1'])
})

test('an image that can’t be uploaded leaves the post without it, reported', async () => {
  const { uploadBlob, ...noBlob } = bsky()
  const { fetch, calls } = stub({ ...noBlob, uploadBlob: [400, { error: 'too big' }], '/api/v2/media': [403, { error: 'scope' }], statuses: [200, { id: '1' }] })
  const results = await announce('1.2.0', changelog, env, fetch)
  assert.match(results[0], /^Bluesky: posted without its image \(com\.atproto\.repo\.uploadBlob: 400/)
  assert.match(results[1], /^Mastodon: posted without its image \(media: 403/)
  assert.equal(JSON.parse(calls.find((c) => c.url.includes('createRecord')).init.body).record.embed, undefined)
  assert.deepEqual(JSON.parse(calls.find((c) => c.url.includes('statuses')).init.body).media_ids, [])
})

test('skips a network without its secrets', async () => {
  const { fetch, calls } = stub(bsky())
  const results = await announce('1.2.0', changelog, { BLUESKY_HANDLE: 'h', BLUESKY_APP_PASSWORD: 'p' }, fetch)
  assert.deepEqual(results, ['Bluesky: posted.', 'Mastodon: skipped, MASTODON_URL and MASTODON_TOKEN not set.', 'X: skipped, X_CLIENT_ID and X_CLIENT_SECRET and X_REFRESH_TOKEN and GH_SECRETS_TOKEN not set.'])
  assert.ok(!calls.some((c) => c.url.includes('statuses')))
})

test('ANNOUNCE_ONLY posts to the networks named, the others left alone', async () => {
  const { fetch, calls } = stub(bsky())
  const results = await announce('1.2.0', changelog, { ...env, ANNOUNCE_ONLY: ' Bluesky ' }, fetch)
  assert.deepEqual(results, ['Bluesky: posted.'])
  assert.ok(!calls.some((c) => c.url.includes('statuses')))
})

test('a failing network is reported and the other still posts', async () => {
  const { fetch } = stub({ ...bsky(), statuses: [500, { error: 'down' }] })
  const results = await announce('1.2.0', changelog, env, fetch)
  assert.equal(results[0], 'Bluesky: posted.')
  assert.match(results[1], /^Mastodon: failed, statuses: 500/)
})

test('a version already on Bluesky is not posted again', async () => {
  const { fetch, calls } = stub(bsky([{ post: { record: { text: `Lithium 1.2.0 is out.\n\n${changelogUrl('1.2.0')}` } } }]))
  const results = await announce('1.2.0', changelog, { BLUESKY_HANDLE: 'h', BLUESKY_APP_PASSWORD: 'p' }, fetch)
  assert.equal(results[0], 'Bluesky: already posted.')
  assert.ok(!calls.some((c) => c.url.includes('createRecord')))
})

test('no changelog section, or a dry run: nothing is sent', async () => {
  const { fetch, calls } = stub({})
  assert.deepEqual(await announce('9.9.9', changelog, env, fetch), ['No changelog section for 9.9.9: nothing posted.'])
  const dry = await announce('1.2.0', changelog, { ...env, ANNOUNCE_DRY_RUN: '1' }, fetch)
  assert.match(dry[0], /^Bluesky \(dry run\):\nLithium 1\.2\.0 is out\./)
  assert.equal(calls.length, 0)
})

const xEnv = { X_CLIENT_ID: 'cid', X_CLIENT_SECRET: 'cs', X_REFRESH_TOKEN: 'r1', GH_SECRETS_TOKEN: 'gh' }
const token = { '/2/oauth2/token': [200, { access_token: 'a2', refresh_token: 'r2' }] }
const none = { bytes: Buffer.from('jpg') }

test('X counts a link as 23 and •, … as 2, and a post fits 280 that way', () => {
  assert.equal(xLength('a https://lithium.stream/changelog/#v1.2.0'), 25)
  assert.equal(xLength('• …'), 5)
  const many = Array.from({ length: 40 }, (_, i) => `Headline number ${i} with some words`)
  const text = post('1.2.0', many, LIMITS.x, xLength)
  assert.ok(xLength(text) <= 280 && xLength(text) > 250)
})

test('X: the refresh token buys an access token and is replaced; the image goes with its alt text', async () => {
  const saved = []
  const { fetch, calls } = stub({ ...token, '/2/media/upload': [200, { data: { id: 'x1' } }], '/2/media/metadata': [200, {}], '/2/tweets': [201, { data: { id: 't1' } }] })
  const results = await announce('1.2.0', changelog, xEnv, fetch, none, async (v) => saved.push(v))
  assert.equal(results[2], 'X: posted.')
  assert.deepEqual(saved, ['r2'])
  const auth = calls[0]
  assert.equal(auth.init.headers.authorization, `Basic ${Buffer.from('cid:cs').toString('base64')}`)
  assert.equal(new URLSearchParams(auth.init.body).get('refresh_token'), 'r1')
  assert.ok(calls.slice(1).every((c) => c.init.headers.authorization === 'Bearer a2'))
  assert.equal(calls[1].init.body.get('media_category'), 'tweet_image')
  assert.equal(JSON.parse(calls[2].init.body).metadata.alt_text.text, IMAGE.alt)
  const tweet = JSON.parse(calls[3].init.body)
  assert.deepEqual(tweet.media, { media_ids: ['x1'] })
  assert.match(tweet.text, /^Lithium 1\.2\.0 is out\./)
})

test('X: a refused refresh token posts nothing and says to authorize again', async () => {
  const { fetch, calls } = stub({ '/2/oauth2/token': [400, { error: 'invalid_request' }] })
  const results = await announce('1.2.0', changelog, xEnv, fetch, none, async () => {})
  assert.match(results[2], /^X: failed, token: 400 invalid_request \(authorize again/)
  assert.equal(calls.length, 1)
})

test('X: a token that can’t be saved still posts, and says so', async () => {
  const { fetch } = stub({ ...token, '/2/media/upload': [200, { data: { id: 'x1' } }], '/2/media/metadata': [200, {}], '/2/tweets': [201, {}] })
  const results = await announce('1.2.0', changelog, xEnv, fetch, none, async () => { throw new Error('no PAT') })
  assert.match(results[2], /^X: posted; its new refresh token wasn't saved \(no PAT\): authorize again/)
})

test('X: a failed image still posts, and a duplicate means already posted', async () => {
  const failed = stub({ ...token, '/2/media/upload': [403, { title: 'Forbidden' }], '/2/tweets': [201, { data: { id: 't1' } }] })
  assert.match((await announce('1.2.0', changelog, xEnv, failed.fetch, none, async () => {}))[2], /^X: posted without its image \(\/2\/media\/upload: 403/)
  assert.equal(JSON.parse(failed.calls.at(-1).init.body).media, undefined)
  const dup = stub({ ...token, '/2/media/upload': [200, { data: { id: 'x1' } }], '/2/media/metadata': [200, {}], '/2/tweets': [403, { detail: 'You are not allowed to create a Tweet with duplicate content.' }] })
  assert.equal((await announce('1.2.0', changelog, xEnv, dup.fetch, none, async () => {}))[2], 'X: already posted.')
})
