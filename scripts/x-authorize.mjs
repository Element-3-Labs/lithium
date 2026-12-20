// Authorizes the release announcements to post on Lithium's X account, once (or again, when the
// `announce` job says so): opens X's consent page, takes its answer on 127.0.0.1:8765 and saves the
// account's refresh token in the repository's X_REFRESH_TOKEN secret (with your `gh` login).
// Sign in to X as @lithiumstream in your browser first.
// X_CLIENT_ID=… X_CLIENT_SECRET=… node scripts/x-authorize.mjs
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const { X_CLIENT_ID: id, X_CLIENT_SECRET: secret } = process.env
if (!id || !secret) {
  console.error('X_CLIENT_ID and X_CLIENT_SECRET must be set (the app in console.x.com).')
  process.exit(2)
}
const redirect = 'http://127.0.0.1:8765/callback'
const verifier = randomBytes(48).toString('base64url')
const state = randomBytes(16).toString('hex')
const url = new URL('https://x.com/i/oauth2/authorize')
for (const [k, v] of Object.entries({
  response_type: 'code',
  client_id: id,
  redirect_uri: redirect,
  scope: 'tweet.read tweet.write users.read media.write offline.access',
  state,
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  code_challenge_method: 'S256',
}))
  url.searchParams.set(k, v)

const server = createServer(async (req, res) => {
  if (!req.url.startsWith('/callback')) return res.end()
  const q = new URL(req.url, redirect).searchParams
  if (q.get('state') !== state || !q.get('code')) {
    res.end(`Not authorized: ${q.get('error') ?? 'wrong state'}`)
    return
  }
  const r = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect, code_verifier: verifier }),
  })
  const token = await r.json().catch(() => ({}))
  if (!token.refresh_token) {
    res.end('X refused the authorization.')
    console.error(`token: ${r.status} ${token.error ?? ''}`)
    process.exit(1)
  }
  execFileSync('gh', ['secret', 'set', 'X_REFRESH_TOKEN'], { input: token.refresh_token, stdio: ['pipe', 'inherit', 'inherit'] })
  res.end('Lithium can post on X. You can close this tab.')
  console.log(`Saved X_REFRESH_TOKEN (scopes: ${token.scope}).`)
  server.close()
}).listen(8765, '127.0.0.1')
console.log(`Open this page, signed in to X as @lithiumstream, and authorize:\n\n${url}\n`)
execFileSync('open', [url.toString()])
