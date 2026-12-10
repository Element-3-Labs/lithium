export const repoUrl = 'https://github.com/Element-3-Labs/lithium'

export const nav: { href: string; label: string; icon: 'download' }[] = [
  { href: '/download/', label: 'Download', icon: 'download' },
]

/** The header's Docs menu: the pages people look for first, then everything. */
export const docs = [
  { href: '/docs/install/', label: 'Install & run', icon: 'server', blurb: 'The desktop app, a server, updates and backups' },
  { href: '/docs/how-it-fits/', label: 'How it fits together', icon: 'navigation', blurb: 'One server, every app talking to it' },
  { href: '/docs/away-from-home/', label: 'Away from home', icon: 'streaming', blurb: 'Reach your server from anywhere' },
  { href: '/docs/wanted/', label: 'Wanted & monitoring', icon: 'downloads', blurb: 'Ask for a title, Lithium finds and files it' },
  { href: '/docs/music-apps/', label: 'Music apps', icon: 'music', blurb: 'Your music in Subsonic and Jellyfin apps' },
  { href: '/docs/api/', label: 'REST API', icon: 'apps', blurb: 'Every endpoint, by feature' },
  { href: '/docs/mcp/', label: 'Agents & MCP', icon: 'agents', blurb: 'Let an AI agent use your server' },
  { href: '/docs/', label: 'All documentation', icon: 'docs', blurb: 'Every guide, from the first steps' },
] as const

export const product = [
  { href: '/features/', label: 'Features', icon: 'features', blurb: 'Everything it does, all free' },
  { href: '/compare/', label: 'Compare', icon: 'compare', blurb: 'Six apps, or one: how it compares' },
] as const

export const media = [
  { href: '/movies/', label: 'Movies', icon: 'movies', blurb: 'Best versions, 4K HDR kept intact' },
  { href: '/shows/', label: 'TV Shows', icon: 'shows', blurb: 'New episodes as they air, Up next' },
  { href: '/music/', label: 'Music', icon: 'music', blurb: 'Lossless, an equalizer by genre' },
  { href: '/radio/', label: 'Radio', icon: 'radio', blurb: 'Live stations, and radios that never end' },
] as const

export const devices = [
  { href: '/devices/desktop/', label: 'Desktop', icon: 'laptop', blurb: 'Mac, Windows and Linux; it can be your server' },
  { href: '/devices/tablet/', label: 'Tablet', icon: 'tablet', blurb: 'Made for touch, the player on its side' },
  { href: '/devices/mobile/', label: 'Mobile', icon: 'phone', blurb: 'Tabs at your thumb, music full screen' },
] as const

export const replaces = [
  { tool: 'Plex or Jellyfin', job: 'Media server and streaming' },
  { tool: 'Sonarr', job: 'TV show monitoring' },
  { tool: 'Radarr', job: 'Movie monitoring' },
  { tool: 'Lidarr', job: 'Music monitoring' },
  { tool: 'An indexer proxy', job: 'Searching your sources' },
  { tool: 'A torrent client', job: 'Downloading, on a schedule' },
]

/** Where Lithium runs; `soon` for apps not released yet. */
export const platforms: { name: string; soon?: true }[] = [
  { name: 'macOS' },
  { name: 'Windows' },
  { name: 'Linux' },
  { name: 'Any browser' },
  { name: 'Phones & tablets' },
  { name: 'Android TV & Google TV', soon: true },
  { name: 'Fire TV', soon: true },
  { name: 'Apple TV', soon: true },
  { name: 'Samsung (Tizen)', soon: true },
  { name: 'LG (webOS)', soon: true },
  { name: 'Xbox', soon: true },
]
