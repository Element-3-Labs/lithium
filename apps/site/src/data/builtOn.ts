// The open-source projects Lithium is built on: the Credits page lists them all, the home page the
// main ones, and feature, media and docs pages the ones behind what they describe (`builtOn`).
export type Project = { name: string; url: string; license: string; does: string }

export const projects = {
  rust: { name: 'Rust', url: 'https://www.rust-lang.org/', license: 'MIT or Apache 2.0', does: 'The language the server is written in.' },
  tokio: { name: 'Tokio', url: 'https://tokio.rs/', license: 'MIT', does: 'Runs everything the server does at once.' },
  axum: { name: 'axum', url: 'https://github.com/tokio-rs/axum', license: 'MIT', does: 'The server’s web API.' },
  hyper: { name: 'hyper', url: 'https://hyper.rs/', license: 'MIT', does: 'The HTTP underneath the API and every stream.' },
  reqwest: { name: 'reqwest', url: 'https://github.com/seanmonstar/reqwest', license: 'MIT or Apache 2.0', does: 'The server’s own web requests: metadata, artwork, indexers.' },
  sqlite: { name: 'SQLite', url: 'https://sqlite.org/', license: 'Public domain', does: 'The database: libraries, accounts, history.' },
  sqlx: { name: 'SQLx', url: 'https://github.com/launchbadge/sqlx', license: 'MIT or Apache 2.0', does: 'Talks to the database.' },
  utoipa: { name: 'utoipa', url: 'https://github.com/juhaku/utoipa', license: 'MIT or Apache 2.0', does: 'Describes the REST API (OpenAPI).' },
  notify: { name: 'notify', url: 'https://github.com/notify-rs/notify', license: 'CC0 1.0', does: 'Sees new files land in your library folders.' },
  rustCrypto: { name: 'RustCrypto', url: 'https://github.com/RustCrypto', license: 'MIT or Apache 2.0', does: 'Password hashing (Argon2) and encrypted stored passwords.' },
  dalek: { name: 'ed25519-dalek', url: 'https://github.com/dalek-cryptography/curve25519-dalek', license: 'BSD 3-Clause', does: 'The key that proves a server is who it says.' },
  sysinfo: { name: 'sysinfo', url: 'https://github.com/GuillaumeGomez/sysinfo', license: 'MIT', does: 'The server’s CPU, memory and network figures.' },
  ffmpeg: { name: 'FFmpeg', url: 'https://ffmpeg.org/', license: 'LGPL 2.1', does: 'Reads media files and converts what a device can’t play.' },
  openh264: { name: 'OpenH264', url: 'https://www.openh264.org/', license: 'BSD 2-Clause', does: 'H.264 video encoding in Lithium’s FFmpeg.' },
  libwebp: { name: 'libwebp', url: 'https://chromium.googlesource.com/webm/libwebp', license: 'BSD 3-Clause', does: 'WebP images in Lithium’s FFmpeg: artwork.' },
  lofty: { name: 'Lofty', url: 'https://github.com/Serial-ATA/lofty-rs', license: 'MIT or Apache 2.0', does: 'Reads music tags.' },
  image: { name: 'image', url: 'https://github.com/image-rs/image', license: 'MIT or Apache 2.0', does: 'Resizes posters and artwork.' },
  hlsjs: { name: 'hls.js', url: 'https://github.com/video-dev/hls.js', license: 'Apache 2.0', does: 'Plays streams in web browsers.' },
  thumbhash: { name: 'ThumbHash', url: 'https://evanw.github.io/thumbhash/', license: 'MIT', does: 'The blurred copy of a picture shown while it loads.' },
  quickXml: { name: 'quick-xml', url: 'https://github.com/tafia/quick-xml', license: 'MIT', does: 'Reads NFO files and indexer feeds, and speaks DLNA.' },
  librqbit: { name: 'librqbit', url: 'https://github.com/ikatson/rqbit', license: 'Apache 2.0', does: 'The BitTorrent engine of the built-in download client.' },
  iroh: { name: 'iroh', url: 'https://www.iroh.computer/', license: 'MIT or Apache 2.0', does: 'Direct, encrypted connections between servers, at home or away.' },
  mdns: { name: 'mdns-sd', url: 'https://github.com/keepsimple1/mdns-sd', license: 'MIT or Apache 2.0', does: 'Finds servers and apps on your network.' },
  smb2: { name: 'smb2', url: 'https://github.com/vdavid/smb2', license: 'MIT or Apache 2.0', does: 'Reads libraries on network shares (SMB).' },
  lettre: { name: 'Lettre', url: 'https://lettre.rs/', license: 'MIT', does: 'Sends notification emails.' },
  whatsappRust: { name: 'whatsapp-rust', url: 'https://github.com/oxidezap/whatsapp-rust', license: 'MIT', does: 'Sends WhatsApp notifications from the number a server links.' },
  igdNext: { name: 'igd-next', url: 'https://github.com/dariusc93/rust-igd', license: 'MIT', does: 'Opens the torrent port on your router (UPnP).' },
  hickory: { name: 'Hickory DNS', url: 'https://github.com/hickory-dns/hickory-dns', license: 'MIT or Apache 2.0', does: 'Checks your server’s own domain name.' },
  zip: { name: 'zip', url: 'https://github.com/zip-rs/zip2', license: 'MIT', does: 'Backup archives, encrypted.' },
  rustyS3: { name: 'rusty-s3', url: 'https://github.com/paolobarbolini/rusty-s3', license: 'BSD 2-Clause', does: 'Backups to S3-compatible storage.' },
  russh: { name: 'russh', url: 'https://github.com/warp-tech/russh', license: 'Apache 2.0', does: 'Backups over SFTP.' },
  react: { name: 'React', url: 'https://react.dev/', license: 'MIT', does: 'The web app, the base of every app.' },
  reactRouter: { name: 'React Router', url: 'https://reactrouter.com/', license: 'MIT', does: 'The app’s pages.' },
  tailwind: { name: 'Tailwind CSS', url: 'https://tailwindcss.com/', license: 'MIT', does: 'The app’s styles.' },
  shadcn: { name: 'shadcn/ui', url: 'https://ui.shadcn.com/', license: 'MIT', does: 'The app’s components.' },
  radix: { name: 'Radix', url: 'https://www.radix-ui.com/', license: 'MIT', does: 'Accessible menus, dialogs and controls.' },
  lucide: { name: 'Lucide', url: 'https://lucide.dev/', license: 'ISC', does: 'The icons.' },
  sonner: { name: 'Sonner', url: 'https://sonner.emilkowal.ski/', license: 'MIT', does: 'The app’s notifications.' },
  spaceGrotesk: { name: 'Space Grotesk', url: 'https://fonts.google.com/specimen/Space+Grotesk', license: 'OFL 1.1', does: 'The app’s display typeface.' },
  vite: { name: 'Vite', url: 'https://vite.dev/', license: 'MIT', does: 'Builds the web app.' },
  tauri: { name: 'Tauri', url: 'https://tauri.app/', license: 'MIT or Apache 2.0', does: 'The desktop app and the Lithium Server app.' },
  capacitor: { name: 'Capacitor', url: 'https://capacitorjs.com/', license: 'MIT', does: 'The Android TV, Google TV and Fire TV app.' },
  reactNativeTvos: { name: 'React Native tvOS', url: 'https://github.com/react-native-tvos/react-native-tvos', license: 'MIT', does: 'The Apple TV app.' },
  expo: { name: 'Expo', url: 'https://expo.dev/', license: 'MIT', does: 'Builds the Apple TV app.' },
} satisfies Record<string, Project>

export type ProjectId = keyof typeof projects
export const projectIds = Object.keys(projects) as [ProjectId, ...ProjectId[]]

/** The Credits page's sections. Every project is in one. */
export const projectGroups: { title: string; ids: ProjectId[] }[] = [
  { title: 'The server', ids: ['rust', 'tokio', 'axum', 'hyper', 'reqwest', 'sqlite', 'sqlx', 'utoipa', 'notify', 'rustCrypto', 'dalek', 'sysinfo'] },
  { title: 'Media and playback', ids: ['ffmpeg', 'openh264', 'libwebp', 'lofty', 'image', 'thumbhash', 'hlsjs', 'quickXml'] },
  { title: 'Downloads and networking', ids: ['librqbit', 'iroh', 'mdns', 'smb2', 'lettre', 'whatsappRust', 'igdNext', 'hickory'] },
  { title: 'Backups', ids: ['zip', 'rustyS3', 'russh'] },
  { title: 'The apps', ids: ['react', 'reactRouter', 'tailwind', 'shadcn', 'radix', 'lucide', 'sonner', 'spaceGrotesk', 'vite', 'tauri', 'capacitor', 'reactNativeTvos', 'expo'] },
]

/** The home page's few. */
export const mainProjects: ProjectId[] = ['ffmpeg', 'librqbit', 'iroh', 'sqlite', 'rust', 'react', 'tauri', 'hlsjs']
