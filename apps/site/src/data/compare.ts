// The Compare page's checked facts, shared with the alternatives pages. Each tool is checked only
// for the job it exists to do: no claims about their other features, and no speed, quality or
// popularity claims (PRODUCT.md, Evidence on Hand).
export const tools = [
  { name: 'Media server', examples: 'Plex, Jellyfin, Emby' },
  { name: 'Monitoring apps', examples: 'Sonarr, Radarr, Lidarr' },
  { name: 'Indexer proxy', examples: 'One app per source list' },
  { name: 'Download client', examples: 'A torrent client' },
]

export const rows: { id: string; job: string; by: number[] }[] = [
  { id: 'organize', job: 'Organize movies, shows and music with posters and details', by: [0] },
  { id: 'stream', job: 'Stream to TVs, computers and browsers', by: [0] },
  { id: 'resume', job: 'Resume where you stopped, on any device', by: [0] },
  { id: 'phone', job: 'Use it from a phone', by: [0] },
  { id: 'music', job: 'Play music full screen, with synced lyrics and a sleep timer', by: [0] },
  { id: 'follow-shows', job: 'Follow shows and get new episodes', by: [1] },
  { id: 'follow-movies', job: 'Follow movies and get them on release', by: [1] },
  { id: 'follow-artists', job: 'Follow artists and get new albums', by: [1] },
  { id: 'quality', job: 'Quality profiles and upgrades', by: [1] },
  { id: 'search', job: 'Search all your sources at once', by: [2] },
  { id: 'download', job: 'Download and seed', by: [3] },
  { id: 'schedule', job: 'Schedule download speeds hour by hour', by: [3] },
]
