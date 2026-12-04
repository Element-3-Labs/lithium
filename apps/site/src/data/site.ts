export const repoUrl = 'https://github.com/Element-3-Labs/lithium'

export const nav: { href: string; label: string; icon: 'features' | 'compare' | 'download' }[] = [
  { href: '/features/library/', label: 'Features', icon: 'features' },
  { href: '/compare/', label: 'Compare', icon: 'compare' },
  { href: '/download/', label: 'Download', icon: 'download' },
]

export const media = [
  { href: '/movies/', label: 'Movies', icon: 'movies', blurb: 'Best versions, 4K HDR kept intact' },
  { href: '/shows/', label: 'TV Shows', icon: 'shows', blurb: 'New episodes as they air, Up next' },
  { href: '/music/', label: 'Music', icon: 'music', blurb: 'Lossless, an equalizer by genre' },
] as const

export const features = [
  { slug: 'library', title: 'Your library, organized', blurb: 'Point Lithium at your folders. It recognizes movies, shows and music, fetches posters and details, and keeps everything tidy.' },
  { slug: 'streaming', title: 'Plays everywhere', blurb: 'Direct play when the screen can, a smooth conversion when it can’t. Subtitles, resume, quality on request and casting.' },
  { slug: 'automation', title: 'Finds what’s missing', blurb: 'Follow a show or an artist and new episodes and albums arrive on their own, from the sources you set up.' },
  { slug: 'sharing', title: 'Share with your people', blurb: 'Profiles for the household, invites for friends, and remote access with no router setup and no account.' },
  { slug: 'apps', title: 'One app on every screen', blurb: 'The same app on your TV, your laptop and your phone’s browser, built for a remote as much as a mouse.' },
] as const

export const replaces = [
  { tool: 'Plex or Jellyfin', job: 'Media server and streaming' },
  { tool: 'Sonarr', job: 'TV show monitoring' },
  { tool: 'Radarr', job: 'Movie monitoring' },
  { tool: 'Lidarr', job: 'Music monitoring' },
  { tool: 'An indexer proxy', job: 'Searching your sources' },
  { tool: 'A torrent client', job: 'Downloading' },
]

export const platforms = ['macOS', 'Windows', 'Linux', 'Android TV & Google TV', 'Fire TV', 'Apple TV', 'Samsung (Tizen)', 'LG (webOS)', 'Xbox']
