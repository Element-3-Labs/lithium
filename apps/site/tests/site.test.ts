import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloads, releaseLinks } from '../src/data/downloads'
import { curlHtml, type Document, example, features, referenced, rows, textHtml, typeHtml, typeOf } from '../src/lib/openapi'
import { NAMES, detectPlatform, fillHtml, normalizeServer, values } from '../src/lib/docsVars'
import { releaseAsset } from '../src/lib/releaseAsset'
import { projectGroups, projects } from '../src/data/builtOn'
import { alternatives } from '../src/data/alternatives'
import { rows as compareRows } from '../src/data/compare'
import { appData } from '../src/lib/appData'

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))

describe('content', () => {
  it('names no tracker, indexer or debrid service', () => {
    // Content-neutral core (AGENTS.md): the site describes tools, never content sources.
    const banned = /\b(the ?pirate ?bay|1337x|rarbg|yts|eztv|nyaa|torrentgalaxy|rutracker|jackett|prowlarr|real-?debrid|alldebrid|premiumize|torbox|usenet)\b/i
    for (const file of [...files('src/content'), ...files('src/pages'), ...files('src/data')]) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(banned)
    }
  })

  it('shows no working download button without a store link', () => {
    const html = readFileSync('dist/download/index.html', 'utf8')
    for (const d of downloads) expect(html).toContain(d.name.replace(/&/g, '&amp;'))
    expect(html.match(/data-placeholder/g)?.length).toBe(downloads.filter((d) => !d.href).length)
    expect(html).not.toMatch(/href="(#|)"/)
  })
})

describe('release links', () => {
  it('point at the release the site was built for, or nowhere', () => {
    expect(releaseLinks(undefined)).toBeNull()
    const links = releaseLinks('0.2.0')!
    const base = 'https://github.com/Element-3-Labs/lithium/releases'
    expect(links['desktop:macOS']).toEqual({ href: `${base}/download/v0.2.0/Lithium_0.2.0_aarch64.dmg`, alt: [{ label: 'Intel Mac', href: `${base}/download/v0.2.0/Lithium_0.2.0_x64.dmg` }] })
    expect(links['desktop:Windows']).toEqual({ href: `${base}/download/v0.2.0/Lithium_0.2.0_x64_en-US.msi` })
    expect(links['desktop:Linux']!.alt![0]!.href).toBe(`${base}/download/v0.2.0/Lithium_0.2.0_amd64.deb`)
    expect(links['server:Linux']).toEqual({
      href: `${base}/download/v0.2.0/lithium-server-0.2.0-x86_64-unknown-linux-gnu.tar.gz`,
      alt: [
        { label: 'arm64', href: `${base}/download/v0.2.0/lithium-server-0.2.0-aarch64-unknown-linux-gnu.tar.gz` },
        { label: '32-bit Arm', href: `${base}/download/v0.2.0/lithium-server-0.2.0-armv7-unknown-linux-gnueabihf.tar.gz` },
      ],
    })
    expect(links['server:Windows']!.href).toBe(`${base}/download/v0.2.0/lithium-server-0.2.0-x86_64-pc-windows-msvc.zip`)
    expect(links['server:Docker']!.href).toBe('/docs/install/#docker')
    expect(links['server-app:macOS']).toEqual({
      href: `${base}/download/v0.2.0/Lithium-Server_0.2.0_aarch64-apple-darwin.dmg`,
      alt: [{ label: 'Intel Mac', href: `${base}/download/v0.2.0/Lithium-Server_0.2.0_x86_64-apple-darwin.dmg` }],
    })
    expect(links['server-app:Windows']!.href).toBe(`${base}/download/v0.2.0/Lithium-Server_0.2.0_x86_64-pc-windows-msvc.msi`)
  })

  it('link only the files the release has', () => {
    const links = releaseLinks('0.2.0', [
      'Lithium_0.2.0_aarch64.dmg',
      'Lithium_0.2.0_amd64.deb',
      'lithium-server-0.2.0-aarch64-unknown-linux-gnu.tar.gz',
      'lithium-server-0.2.0-x86_64-pc-windows-msvc.zip',
    ])!
    expect(links['desktop:macOS']!.alt).toBeUndefined()
    expect(links['desktop:Windows']).toBeUndefined()
    expect(links['desktop:Linux']!.href).toMatch(/Lithium_0\.2\.0_amd64\.deb$/)
    expect(links['desktop:Linux']!.alt).toBeUndefined()
    expect(links['server:Linux']).toEqual({ href: expect.stringMatching(/aarch64-unknown-linux-gnu\.tar\.gz$/) })
    expect(links['server:macOS']).toBeUndefined()
    expect(links['server:Windows']!.alt).toBeUndefined()
    expect(links['server-app:macOS']).toBeUndefined()
  })
})

describe('analytics', () => {
  it('knows every installer the download page links, so its clicks count by platform', () => {
    const links = releaseLinks('0.2.0')!
    const hrefs = Object.values(links).flatMap((l) => [l.href, ...(l.alt ?? []).map((a) => a.href)]).filter((h) => h.startsWith('https://github.com'))
    expect(hrefs).toHaveLength(17)
    for (const h of hrefs) expect(releaseAsset(h.split('/').pop()!), h).not.toBeNull()
    expect(releaseAsset('Lithium_0.2.0_aarch64.dmg')).toEqual({ app: 'desktop', platform: 'macos', arch: 'arm64', format: 'dmg', version: '0.2.0' })
    expect(releaseAsset('lithium-server-0.2.0-aarch64-unknown-linux-gnu.tar.gz')).toMatchObject({ app: 'server', platform: 'linux', arch: 'arm64' })
    expect(releaseAsset('lithium-server-0.2.0-armv7-unknown-linux-gnueabihf.tar.gz')).toMatchObject({ app: 'server', platform: 'linux', arch: 'arm' })
    expect(releaseAsset('lithium-server-0.2.0-aarch64-pc-windows-msvc.zip')).toMatchObject({ app: 'server', platform: 'windows', arch: 'arm64' })
    expect(releaseAsset('Lithium-Server_0.2.0_x86_64-unknown-linux-gnu.deb')).toEqual({ app: 'server-app', platform: 'linux', arch: 'x64', format: 'deb', version: '0.2.0' })
    expect(releaseAsset('Lithium-Server_0.2.0_aarch64-apple-darwin.app.tar.gz')).toBeNull()
    expect(releaseAsset('Lithium_0.2.0_x64_en-US.msi.sig')).toBeNull()
  })

  it('the open-a-shared-link page loads no analytics', () => {
    expect(readFileSync(join('dist/open/index.html'), 'utf8')).not.toMatch(/posthog\.init|i\.posthog\.com/)
  })

  it('loads PostHog only from the consent-gated script', () => {
    // The old API reference only redirects, and the open-a-shared-link page holds a person's server: no analytics at all.
    const none = [join('dist/docs/api/reference/index.html'), join('dist/open/index.html')]
    for (const page of files('dist').filter((f) => f.endsWith('.html') && !none.includes(f))) {
      const html = readFileSync(page, 'utf8')
      const gated = [...html.matchAll(/<script type="text\/plain" data-consent[^>]*>[\s\S]*?<\/script>/g)].map((m) => m[0]).join('')
      expect(gated, page).toContain('posthog.init')
      expect(html.replace(gated, ''), page).not.toMatch(/posthog\.init|i\.posthog\.com/)
    }
  })
})

describe('built site', () => {
  const pages = files('dist').filter((f) => f.endsWith('.html'))
  const exists = (path: string) => {
    const clean = path.split(/[?#]/)[0]!
    return [join('dist', clean), join('dist', clean, 'index.html')].some((p) => {
      try { return statSync(p).isFile() } catch { return false }
    })
  }

  it('states the real license and has the Downloads page', () => {
    const home = readFileSync('dist/index.html', 'utf8')
    expect(home).not.toMatch(/AGPL/)
    expect(home).toContain('Apache License 2.0')
    expect(home).not.toMatch(/FSL-1\.1/)
    expect(exists('/features/downloads/')).toBe(true)
  })

  it('has every internal link resolve', () => {
    for (const page of pages) {
      for (const [, href] of readFileSync(page, 'utf8').matchAll(/href="(\/[^"]*)"/g)) {
        expect(exists(href!), `${page} → ${href}`).toBe(true)
      }
    }
  })

  it('links the legal pages from every footer', () => {
    // The old API reference only redirects.
    for (const page of pages.filter((p) => p !== join('dist/docs/api/reference/index.html'))) {
      const html = readFileSync(page, 'utf8')
      for (const path of ['/privacy/', '/terms/', '/cookies/', '/legal/', '/credits/']) expect(html, page).toContain(`href="${path}"`)
    }
  })
})

// The docs list facts of the server; these fail when the server gains one the docs don't name.
describe('docs match the server', () => {
  const server = (file: string) => readFileSync(join('../../crates/lithium-server/src', file), 'utf8')
  const doc = (name: string) => readFileSync(`src/content/docs/${name}.md`, 'utf8')

  it('names every LITHIUM_* variable and its flag', () => {
    const vars = [...server('config.rs').matchAll(/env = "(LITHIUM_[A-Z_]+)"/g)].map((m) => m[1]!)
    expect(vars.length).toBeGreaterThan(10)
    const page = doc('configuration')
    for (const v of vars) {
      expect(page, v).toContain(`\`${v}\``)
      expect(page, v).toContain(`\`--${v.slice('LITHIUM_'.length).toLowerCase().replace(/_/g, '-')}\``)
    }
  })

  it('lists every write a Control token may make', () => {
    const block = server('auth.rs').match(/const CONTROL_WRITES[^=]*= &\[([\s\S]*?)\];/)![1]!
    const rules = [...block.matchAll(/"([A-Z*]+) ([^"]+)"/g)]
    expect(rules.length).toBeGreaterThan(10)
    const page = doc('tokens')
    for (const [, method, path] of rules) expect(page, `${method} ${path}`).toContain(`| \`${method}\` | \`${path}\` |`)
  })

  it('lists every MCP tool', () => {
    const tools = [...server('mcp.rs').matchAll(/tool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!)
    expect(tools.length).toBeGreaterThan(20)
    const page = doc('mcp')
    for (const t of tools) expect(page, t).toContain(`| \`${t}\` |`)
  })

  it('puts every OpenAPI operation on exactly one feature page, and gives every tag a page', () => {
    const spec = JSON.parse(readFileSync('../../packages/api-client/openapi.json', 'utf8'))
    const ops = Object.values(spec.paths as Record<string, Record<string, { operationId: string; tags?: string[] }>>).flatMap((item) => Object.values(item))
    const tags = new Set([...(spec.tags as { name: string }[]).map((t) => t.name), ...ops.flatMap((op) => op.tags ?? [])])
    const featurePages = readdirSync('dist/docs/api').filter((d) => d !== 'reference' && statSync(join('dist/docs/api', d)).isDirectory())
    const html = Object.fromEntries(featurePages.map((d) => [d, readFileSync(join('dist/docs/api', d, 'index.html'), 'utf8')]))
    for (const tag of tags) expect(featurePages, tag).toContain(tag)
    let total = 0
    for (const op of ops) {
      const on = featurePages.filter((d) => html[d]!.includes(`<section id="${op.operationId}"`))
      expect(on, op.operationId).toEqual([op.tags?.[0]])
      total++
    }
    expect(Object.values(html).reduce((n, h) => n + (h.match(/data-operation/g)?.length ?? 0), 0)).toBe(total)
    // Every operation looked for in every page: more than the default 5 s on a busy Mac.
  }, 30_000)

  it('lands every API reference anchor on its target', () => {
    const cache = new Map<string, Set<string | undefined>>()
    const ids = (path: string) => cache.get(path) ?? cache.set(path, new Set([...readFileSync(path, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))).get(path)!
    for (const page of files('dist/docs/api').filter((f) => f.endsWith('.html') && !f.includes('reference'))) {
      for (const [, path, hash] of readFileSync(page, 'utf8').matchAll(/href="(\/docs\/api\/[^"#]*)?#([^"]+)"/g)) {
        const target = path ? join('dist', path, 'index.html') : page
        expect(ids(target).has(hash!), `${page} → ${path ?? ''}#${hash}`).toBe(true)
      }
    }
  })
})

describe('API reference rendering', () => {
  it('writes schemas as short types', () => {
    expect(typeOf({ $ref: '#/components/schemas/Item' })).toBe('Item')
    expect(typeOf({ type: 'array', items: { $ref: '#/components/schemas/Item' } })).toBe('Item[]')
    expect(typeOf({ type: ['string', 'null'] })).toBe('string | null')
    expect(typeOf({ oneOf: [{ type: 'null' }, { $ref: '#/components/schemas/Scope' }] })).toBe('null | Scope')
    expect(typeOf({ enum: ['asc', 'desc'] })).toBe('"asc" | "desc"')
    expect(typeOf({})).toBe('object')
  })

  it('escapes doc text before adding code spans', () => {
    expect(textHtml('Use `<b>` & "x"\n\nNext')).toBe('<p>Use <code>&lt;b&gt;</code> &amp; &quot;x&quot;</p><p>Next</p>')
  })

  const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
  const doc: Document = {
    info: { version: '1' },
    tags: [{ name: 'items' }],
    paths: {
      '/api/v1/items/{id}': {
        get: { operationId: 'get_item', tags: ['items'], summary: 'One item.', 'x-scope': 'read', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }] },
        patch: { operationId: 'update_item', tags: ['items'], 'x-scope': 'full', 'x-admin': true, requestBody: { content: { 'application/json': { schema: ref('Patch') } } } },
      },
      '/api/v1/health': { get: { operationId: 'health', tags: ['system'], security: [{}] } },
      '/api/v1/odd': { get: { operationId: 'odd', tags: ['zzz'], summary: 'Something (admins).' } },
    },
    components: {
      schemas: {
        Node: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, children: { type: 'array', items: ref('Node') }, kind: { type: 'string', enum: ['a', 'b'] } } },
        Patch: { allOf: [ref('Base'), { type: 'object', properties: { extra: { type: 'object', properties: { deep: { type: ['integer', 'null'], minimum: 1, maximum: 9 } } } } }] },
        Base: { type: 'object', properties: { title: { type: 'string', description: 'The title.' } } },
        Command: { oneOf: [{ type: 'object', required: ['type'], properties: { type: { type: 'string', enum: ['say'] }, text: { type: 'string' } } }] },
      },
    },
  }

  it('links component schemas in types', () => {
    expect(typeHtml({ type: 'array', items: ref('Node') })).toBe('<a href="#schema-Node">Node</a>[]')
    expect(typeHtml({ oneOf: [{ type: 'null' }, ref('Node')] }, () => undefined)).toBe('null | Node')
    expect(typeHtml({ type: 'string', enum: ['a', 'b'] })).toBe('string')
  })

  it('lists fields with nesting, flattened parts, variants, and stops at recursion', () => {
    const node = rows(doc, ref('Node'))
    expect(node.map((r) => [r.name, r.required, r.type])).toEqual([['name', true, 'string'], ['children', false, '<a href="#schema-Node">Node</a>[]'], ['kind', false, 'string']])
    expect(node[2]!.values).toEqual(['"a"', '"b"'])
    const patch = rows(doc, ref('Patch'))
    expect(patch.map((r) => [r.name, r.depth])).toEqual([['title', 0], ['extra', 0], ['extra.deep', 1]])
    expect(patch[2]!.facts).toEqual(['1 to 9'])
    expect(rows(doc, ref('Command')).map((r) => r.name)).toEqual(['type: "say"', 'type', 'text'])
    expect(referenced(doc, { a: ref('Patch') })).toEqual(['Base', 'Patch'])
    expect(referenced(doc, ref('Node'))).toEqual(['Node'])
  })

  it('makes example bodies and curl commands', () => {
    expect(example(doc, ref('Node'))).toEqual({ name: '…' })
    expect(example(doc, ref('Patch'))).toEqual({ title: '…', extra: { deep: 1 } })
    const [items] = features(doc)
    const get = curlHtml(doc, items!.operations[0]!, { server: 'http://s', token: 't' })
    expect(get).toBe('curl "<span data-var="server" class="var">http://s</span>/api/v1/items/1" \\\n  -H "Authorization: Bearer <span data-var="token" class="var">t</span>"')
    expect(curlHtml(doc, items!.operations[1]!, { server: 's', token: 't' })).toContain(`-X PATCH`)
    const health = features(doc).find((f) => f.tag === 'system')!.operations[0]!
    expect(curlHtml(doc, health, { server: 's', token: 't' })).not.toContain('Authorization')
  })

  it('orders features, names unknown tags after themselves, and reads scope and admin marks', () => {
    const all = features(doc)
    expect(all.map((f) => [f.tag, f.name])).toEqual([['items', 'Browsing & search'], ['system', 'System'], ['zzz', 'zzz']])
    const [get, patch] = all[0]!.operations
    expect([get!.scope, get!.admin, patch!.scope, patch!.admin]).toEqual(['read', false, 'full', true])
    expect(all[1]!.operations[0]).toMatchObject({ public: true, scope: undefined })
    // Only the server's mark counts, not words in a summary.
    expect(all[2]!.operations[0]!.admin).toBe(false)
  })
})

describe('"Your server" in the docs', () => {
  it('reads an address as an origin, or refuses it', () => {
    expect(normalizeServer('192.168.1.10')).toBe('http://192.168.1.10:8730')
    expect(normalizeServer('nas.local:9000')).toBe('http://nas.local:9000')
    expect(normalizeServer('https://media.example.com/some/path/')).toBe('https://media.example.com')
    expect(normalizeServer('http://localhost:8730')).toBe('http://localhost:8730')
    expect(normalizeServer('localhost:9000')).toBe('http://localhost:9000')
    expect(normalizeServer('ftp://x')).toBeNull()
    expect(normalizeServer('mailto:a@b.c')).toBeNull()
    expect(normalizeServer('javascript:alert(1)')).toBeNull()
    expect(normalizeServer('  ')).toBeNull()
  })

  it('derives every value, with defaults', () => {
    expect(values({})).toEqual({ server: 'http://localhost:8730', ws: 'ws://localhost:8730', host: 'den.example.com', token: 'lit_…', archive: 'lithium-server-<version>-x86_64-unknown-linux-gnu' })
    const v = values({ server: 'https://media.example.com', token: ' lit_x ', platform: 'aarch64-apple-darwin' }, '0.2.0')
    expect(v).toEqual({ server: 'https://media.example.com', ws: 'wss://media.example.com', host: 'media.example.com', token: 'lit_x', archive: 'lithium-server-0.2.0-aarch64-apple-darwin' })
    expect(values({ server: '192.168.1.10' }).host).toBe('den.example.com')
    expect(values({ server: 'not a url at all' }).server).toBe('http://localhost:8730')
  })

  it('starts with the visitor\'s platform', () => {
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('aarch64-apple-darwin')
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('x86_64-pc-windows-msvc')
    expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('x86_64-unknown-linux-gnu')
  })

  it('fills placeholders with escaped spans', () => {
    expect(fillHtml('<code>{{archive}}</code>', values({}))).toBe('<code><span data-var="archive" class="var">lithium-server-&lt;version&gt;-x86_64-unknown-linux-gnu</span></code>')
  })

  it('uses only known placeholders, and leaves none in the built pages', () => {
    for (const file of files('src/content/docs')) {
      for (const [, name] of readFileSync(file, 'utf8').matchAll(/\{\{(\w+)\}\}/g)) expect(NAMES as readonly string[], `${file}: ${name}`).toContain(name)
    }
    for (const page of files('dist/docs').filter((f) => f.endsWith('.html'))) expect(readFileSync(page, 'utf8'), page).not.toMatch(/\{\{\w+\}\}/)
    expect(readFileSync('dist/docs/mcp/index.html', 'utf8')).toContain('data-var="token"')
    expect(readFileSync('dist/docs/api/index.html', 'utf8')).toContain('data-var="ws"')
  })
})

describe('open-source credits', () => {
  it('lists every project once on the Credits page, with its link and license', () => {
    const grouped = projectGroups.flatMap((g) => g.ids)
    expect([...grouped].sort()).toEqual(Object.keys(projects).sort())
    const html = readFileSync('dist/credits/index.html', 'utf8')
    for (const p of Object.values(projects)) {
      expect(p.url).toMatch(/^https:\/\//)
      expect(html).toContain(`href="${p.url}"`)
      expect(html).toContain(p.license)
    }
  })

  it('names the projects behind a page there', () => {
    expect(readFileSync('dist/features/downloads/index.html', 'utf8')).toContain('href="https://github.com/ikatson/rqbit"')
    expect(readFileSync('dist/docs/playback/index.html', 'utf8')).toMatch(/Built on open source[\s\S]*FFmpeg/)
  })
})

describe('alternatives pages', () => {
  const ld = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]!))

  it('only use the Compare page\'s rows', () => {
    const ids = new Set(compareRows.map((r) => r.id))
    for (const a of alternatives) for (const id of a.rows) expect(ids.has(id), `${a.slug}: ${id}`).toBe(true)
  })

  it('name the tool, link Download and Compare, and make no unmeasured claim', () => {
    for (const a of alternatives) {
      const html = readFileSync(`dist/alternatives/${a.slug}/index.html`, 'utf8')
      expect(html).toContain(`<title>${a.title} · Lithium</title>`)
      expect(html).toMatch(new RegExp(`<h1[^>]*>${a.title}</h1>`))
      expect(html).toContain('href="/download/"')
      expect(html).toContain('href="/compare/"')
      const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
      const text = main.replace(/<[^>]+>/g, ' ')
      expect(text, a.slug).not.toMatch(/\b(faster|better|best|fastest|popular|users love|millions)\b/i)
      expect(ld(html).some((d) => d['@type'] === 'SoftwareApplication'), a.slug).toBe(true)
    }
  })

  it('are linked from Compare, the sitemap and the search', () => {
    const compare = readFileSync('dist/compare/index.html', 'utf8')
    const sitemap = readFileSync('dist/sitemap-0.xml', 'utf8')
    const search = readFileSync('dist/search.json', 'utf8')
    for (const a of alternatives) {
      expect(compare).toContain(`href="/alternatives/${a.slug}/"`)
      expect(sitemap).toContain(`https://lithium.stream/alternatives/${a.slug}/`)
      expect(search).toContain(`/alternatives/${a.slug}/`)
    }
  })

  it('home and Download describe the app with its version and download page', () => {
    for (const page of ['dist/index.html', 'dist/download/index.html']) {
      const app = ld(readFileSync(page, 'utf8')).find((d) => d['@type'] === 'SoftwareApplication')
      expect(app, page).toBeTruthy()
      expect(app.downloadUrl).toBe('https://lithium.stream/download/')
      expect(app.softwareVersion).toMatch(/^\d+\.\d+\.\d+/)
    }
    expect(ld(readFileSync('dist/features/index.html', 'utf8'))).toEqual([])
  })

  it('leave the version out when there is none', () => {
    const d = appData({ url: 'u', description: 'd', image: 'i', site: 'https://lithium.stream' })
    expect(d).not.toHaveProperty('softwareVersion')
    expect(appData({ url: 'u', description: 'd', image: 'i', site: 'https://lithium.stream', version: '1.0.0' }).softwareVersion).toBe('1.0.0')
  })
})
