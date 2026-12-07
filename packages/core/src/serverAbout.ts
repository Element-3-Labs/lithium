/** Where the server's data folder was chosen (`data_dir_source` of `GET /stats/server`). */
export type DataDirSource = 'default' | 'flag' | 'env' | 'file' | 'desktop' | 'server-app'

/** How to move the server's data elsewhere, for where its folder was chosen. */
export function dataFolderHint(source: DataDirSource, configFile?: string | null): string {
  const move = 'Stop the server first and move this folder’s contents there: the database, keys and artwork live here.'
  switch (source) {
    case 'desktop':
      return 'The desktop app keeps its server’s data here. It can’t be moved yet.'
    case 'server-app':
      return `Set in the Lithium Server app: choose another folder in its Settings. ${move}`
    case 'file':
      return `Change data_dir in ${configFile ?? 'lithium.toml'}. ${move}`
    case 'flag':
      return `Set by --data-dir where the server is started: change it there. ${move}`
    case 'env':
      return `Set by the LITHIUM_DATA_DIR variable: change it where the server is started. ${move}`
    default:
      return `Start the server with --data-dir /path (or LITHIUM_DATA_DIR=/path), or set data_dir in lithium.toml in this folder. ${move}`
  }
}

/** A data folder part's name as people read it. */
export function storagePartLabel(name: string): string {
  const labels: Record<string, string> = {
    database: 'Database',
    images: 'Artwork',
    thumbnails: 'Preview thumbnails',
    subtitles: 'Downloaded subtitles',
    'subtitles-cache': 'Subtitles cache',
    'offline-cache': 'Offline copies',
    transcode: 'Conversions in progress',
    torrents: 'Torrent state',
    downloads: 'Downloads',
    tools: 'FFmpeg',
    other: 'Keys and settings',
  }
  return labels[name] ?? name
}
