// The command palette's index, written once at build time as /search.json and loaded on first open.
import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { icons } from '../components/icons'
import { alternatives } from '../data/alternatives'
import { catalog } from '../data/catalog'
import { devices, docs as docsMenu, media } from '../data/site'
import { features, readDocument } from '../lib/openapi'
import { buildIndex, type DocPage, type Index, KINDS, type Page } from '../lib/search'

export const GET: APIRoute = async () => {
  const byOrder = <T extends { data: { order: number } }>(a: T, b: T) => a.data.order - b.data.order
  const topics = [...media, ...devices]
  const topic = (folder: string, e: { id: string; data: { title: string; description: string } }): Page => {
    const item = topics.find((t) => t.href === `${folder}${e.id}/`)!
    return { title: e.data.title, url: item.href, context: item.blurb, icon: item.icon, keywords: e.data.description }
  }
  const pages: Page[] = [
    { title: 'Home', url: '/', context: 'Your media, one free app', icon: 'house' },
    ...(await getCollection('media')).sort(byOrder).map((e) => topic('/', e)),
    ...(await getCollection('devices')).sort(byOrder).map((e) => topic('/devices/', e)),
    { title: 'Features', url: '/features/', context: 'Everything it does, all free', icon: 'features' },
    ...(await getCollection('features')).sort(byOrder).map((e) => ({ title: e.data.title, url: `/features/${e.id}/`, context: 'Features', icon: e.id, keywords: e.data.description })),
    { title: 'Compare', url: '/compare/', context: 'With Plex, Jellyfin, Sonarr and Radarr', icon: 'compare', keywords: 'plex|jellyfin|sonarr|radarr|lidarr|alternative' },
    ...alternatives.map((a) => ({ title: a.title, url: `/alternatives/${a.slug}/`, context: 'Compare', icon: 'compare', keywords: `${a.name}|alternative` })),
    { title: 'Changelog', url: '/changelog/', context: 'What changed in each release', icon: 'docs', keywords: 'release notes|what’s new|version|updates' },
    { title: 'Donate', url: '/donate/', context: 'Support Lithium on GitHub Sponsors', icon: 'heart', keywords: 'sponsor|support' },
    ...(await getCollection('legal')).map((e) => ({ title: e.data.title, url: `/${e.id}/`, context: 'Legal', icon: 'shield' })),
  ]

  const groups = ['Get started', 'The big picture', 'Watching', 'Getting new media', 'Looking after the library', 'Run it', 'Build on it']
  const docEntries = (await getCollection('docs')).sort((a, b) => groups.indexOf(a.data.group) - groups.indexOf(b.data.group) || a.data.order - b.data.order)
  const docs: DocPage[] = docEntries.map((e) => {
    const url = e.id === 'index' ? '/docs/' : `/docs/${e.id}/`
    const menu = docsMenu.find((d) => d.href === url)
    return {
      title: e.id === 'index' ? 'Documentation' : e.data.title,
      url,
      context: e.id === 'index' ? 'Every guide, from the first steps' : e.data.group,
      icon: menu?.icon ?? 'docs',
      keywords: e.data.description,
      headings: (e.rendered?.metadata?.headings ?? []) as DocPage['headings'],
    }
  })

  const api = features(readDocument())
  const entries = buildIndex({ pages, docs, api, cards: catalog })

  // Only the icons the palette shows, so the page itself carries none.
  const used = new Set([...entries.map((e) => e.i), ...KINDS.map((k) => k.icon), 'search', 'docs', 'hash'])
  const index: Index = { icons: Object.fromEntries(Object.entries(icons).filter(([name]) => used.has(name))), entries }
  return new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } })
}
