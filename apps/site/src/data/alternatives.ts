// The pages people search for: "<tool> alternative". Every fact here is one the Compare page or
// the docs already state: no claims about the other tool beyond the jobs compared, and no speed,
// quality or popularity claims (PRODUCT.md, Evidence on Hand).
import { rows } from './compare'

export interface Alternative {
  slug: string
  /** What people search an alternative to. */
  name: string
  /** The heading over the jobs this page is about. */
  heading: string
  title: string
  description: string
  intro: string
  /** The Compare page's rows this page is about (the jobs the named tool does). */
  rows: string[]
  /** Facts about Lithium for this audience, each from the docs. */
  points: { title: string; text: string; href: string }[]
}

const free = { title: 'Free and open source', text: 'Apache-2.0, with no account, no subscription and nothing locked behind a paid plan.', href: '/donate/' }
const folders = { title: 'Your folders as they are', text: 'Lithium reads the file and folder names Plex and Jellyfin use, so your library shows up with nothing to move or rename.', href: '/docs/install/' }
const away = { title: 'Away from home, no port forwarding', text: 'Your server is reached through an encrypted connection, directly when the network allows and through a relay otherwise, with no account with anyone.', href: '/docs/away-from-home/' }

export const alternatives: Alternative[] = [
  {
    slug: 'plex',
    name: 'Plex',
    heading: 'What Plex does, Lithium does',
    title: 'A free, open-source Plex alternative',
    description: 'Lithium is a free, open-source media server for your movies, shows and music, with monitoring and downloads built in. It reads the folders you use with Plex.',
    intro: 'Lithium organizes and streams your movies, shows and music like a media server does, and also follows new releases and downloads them, in one free app you run at home.',
    rows: ['organize', 'stream', 'resume', 'phone', 'music'],
    points: [free, folders, away],
  },
  {
    slug: 'jellyfin',
    name: 'Jellyfin',
    heading: 'What Jellyfin does, Lithium does',
    title: 'A Jellyfin alternative with monitoring and downloads built in',
    description: 'Lithium is a free, open-source media server like Jellyfin, with show, movie and music monitoring and a download engine in the same app. Jellyfin music apps work with it.',
    intro: 'Like Jellyfin, Lithium is free and open source. It also follows shows, movies and artists and fetches what comes out, so there are no other apps to connect.',
    rows: ['organize', 'stream', 'resume', 'phone', 'music'],
    points: [
      folders,
      { title: 'Jellyfin music apps work', text: 'Finamp, Manet, Feishin and Music Assistant connect to Lithium for your music.', href: '/docs/music-apps/' },
      away,
    ],
  },
  {
    slug: 'sonarr-radarr',
    name: 'Sonarr and Radarr',
    heading: 'What Sonarr and Radarr do, Lithium does',
    title: 'Sonarr, Radarr and Lidarr in one app',
    description: 'Lithium follows shows, movies and artists, searches your sources, downloads and files what it finds, then plays it: one app in place of Sonarr, Radarr, Lidarr, an indexer proxy and a torrent client.',
    intro: 'Quality profiles, wanted lists, a calendar and release decisions work the way you expect. The difference: no API keys between apps, one set of folders and one set of users.',
    rows: ['follow-shows', 'follow-movies', 'follow-artists', 'quality', 'search', 'download', 'schedule'],
    points: [
      { title: 'Nothing to connect', text: 'Monitoring, searching, downloading and playing are one app, so no keys or paths have to agree.', href: '/docs/how-it-fits/' },
      { title: 'Watch while it downloads', text: 'A video can start playing from the built-in engine before the download is done.', href: '/features/automation/' },
      free,
    ],
  },
  {
    slug: 'music-server',
    name: 'a music server',
    heading: 'For your music',
    title: 'A self-hosted music server that works with Subsonic and Jellyfin apps',
    description: 'Lithium plays your music library in its own apps and in Subsonic and Jellyfin music apps like Symfonium, Amperfy, Feishin and Finamp, and follows artists for new albums.',
    intro: 'Lithium serves your music to its own apps and speaks the Subsonic and Jellyfin APIs, so the music app you already like keeps working. It also follows your artists and gets their new albums.',
    rows: ['music', 'follow-artists', 'phone'],
    points: [
      { title: 'Subsonic apps', text: 'Symfonium, Tempo, Amperfy, play:Sub, Substreamer, Feishin and others, through the Subsonic API with OpenSubsonic.', href: '/docs/music-apps/' },
      { title: 'Jellyfin music apps', text: 'Finamp, Manet, Feishin and Music Assistant, with one music app password.', href: '/docs/music-apps/' },
      free,
    ],
  },
  {
    slug: 'nas',
    name: 'a NAS media server',
    heading: 'On your NAS',
    title: 'A media server for your NAS',
    description: 'Run Lithium on your NAS with Docker or as one Linux program, for x64, arm64 and 32-bit Arm: your movies, shows and music, monitoring and downloads in one app.',
    intro: 'One Docker image for x64, arm64 and 32-bit Arm, or one Linux archive with the server, FFmpeg and the web app. Point it at the folders on your NAS and open it from any browser or app.',
    rows: ['organize', 'stream', 'follow-shows', 'follow-movies', 'download'],
    points: [
      { title: 'Docker or one program', text: 'The image runs anywhere Docker does; the Linux archive runs on most NAS systems without it.', href: '/docs/install/#docker' },
      folders,
      away,
    ],
  },
]

/** The Compare rows an alternative is about, in the Compare page's order. */
export const rowsOf = (a: Alternative) => rows.filter((r) => a.rows.includes(r.id))
/** Everything else Lithium does in the same app. */
export const restOf = (a: Alternative) => rows.filter((r) => !a.rows.includes(r.id))
