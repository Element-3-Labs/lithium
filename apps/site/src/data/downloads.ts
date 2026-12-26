// Store links: fill `href` when an app is published. An empty href shows "Coming soon".
// The desktop apps and the server archives link to the release the site was built for
// (PUBLIC_LITHIUM_VERSION, set by the lithium-production workflow).
export type Download = {
  name: string
  kind: 'desktop' | 'tv' | 'phone' | 'server-app' | 'server'
  note: string
  href: string
  store: string
  /** Other files of the same app (Intel Macs, .deb, other architectures). */
  alt?: { label: string; href: string }[]
}

const RELEASES = 'https://github.com/Element-3-Labs/lithium/releases'

/**
 * The release files of `version` (Tauri's names: Lithium_<version>_<arch>.<ext>); none without a
 * version. With `assets` (the release's file names), only files it has are linked.
 */
export function releaseLinks(version: string | undefined, assets?: string[]) {
  if (!version) return null
  const url = (file: string) => (!assets || assets.includes(file) ? `${RELEASES}/download/v${version}/${file}` : '')
  const file = (arch: string) => url(`Lithium_${version}_${arch}`)
  const app = (triple: string, ext: string) => url(`Lithium-Server_${version}_${triple}.${ext}`)
  const server = (triple: string) => url(`lithium-server-${version}-${triple}.${triple.includes('windows') ? 'zip' : 'tar.gz'}`)
  const links: Record<string, { href: string; alt?: Download['alt'] }> = {}
  // Keyed `kind:name`. The first present file is the button, the others become extra links.
  const add = (name: string, files: [label: string, href: string][]) => {
    const [first, ...rest] = files.filter(([, href]) => href)
    if (!first) return
    links[name] = { href: first[1], ...(rest.length && { alt: rest.map(([label, href]) => ({ label, href })) }) }
  }
  add('desktop:macOS', [['Apple silicon', file('aarch64.dmg')], ['Intel Mac', file('x64.dmg')]])
  add('desktop:Windows', [['x64', file('x64_en-US.msi')]])
  add('desktop:Linux', [['AppImage', file('amd64.AppImage')], ['.deb', file('amd64.deb')]])
  add('server-app:macOS', [['Apple silicon', app('aarch64-apple-darwin', 'dmg')], ['Intel Mac', app('x86_64-apple-darwin', 'dmg')]])
  add('server-app:Windows', [['x64', app('x86_64-pc-windows-msvc', 'msi')]])
  add('server-app:Linux', [['AppImage', app('x86_64-unknown-linux-gnu', 'AppImage')], ['.deb', app('x86_64-unknown-linux-gnu', 'deb')]])
  add('server:Linux', [
    ['x64', server('x86_64-unknown-linux-gnu')],
    ['arm64', server('aarch64-unknown-linux-gnu')],
    ['32-bit Arm', server('armv7-unknown-linux-gnueabihf')],
  ])
  add('server:macOS', [['Apple silicon', server('aarch64-apple-darwin')], ['Intel Mac', server('x86_64-apple-darwin')]])
  add('server:Windows', [['x64', server('x86_64-pc-windows-msvc')], ['Windows on Arm', server('aarch64-pc-windows-msvc')]])
  links['server:Docker'] = { href: '/docs/install/#docker' }
  return links
}

const assets = import.meta.env.PUBLIC_LITHIUM_ASSETS as string | undefined
const released = releaseLinks(import.meta.env.PUBLIC_LITHIUM_VERSION, assets ? assets.split(',') : undefined)

const stores: Download[] = [
  { name: 'macOS', kind: 'desktop', note: 'Runs a server on your Mac, or connects to one.', href: '', store: 'Download for macOS' },
  { name: 'Windows', kind: 'desktop', note: 'Runs a server on your PC, or connects to one.', href: '', store: 'Download for Windows' },
  { name: 'Linux', kind: 'desktop', note: 'AppImage and .deb. Runs a server, or connects to one.', href: '', store: 'Download for Linux' },
  { name: 'Android TV & Google TV', kind: 'tv', note: 'For Android TV, Google TV and NVIDIA Shield, on Android 8.0 or later.', href: '', store: 'Get it on Google Play' },
  { name: 'Fire TV', kind: 'tv', note: 'For Fire TV sticks and Fire TV televisions, on Fire OS 7 or later.', href: '', store: 'Get it on Amazon Appstore' },
  { name: 'Apple TV', kind: 'tv', note: 'For Apple TV HD and 4K.', href: '', store: 'Download on the App Store' },
  { name: 'Samsung TV', kind: 'tv', note: 'For Samsung Smart TVs (Tizen).', href: '', store: 'Get it on Samsung Apps' },
  { name: 'LG TV', kind: 'tv', note: 'For LG Smart TVs (webOS).', href: '', store: 'Get it on LG Content Store' },
  { name: 'Xbox', kind: 'tv', note: 'For Xbox Series X|S and Xbox One.', href: '', store: 'Get it from Microsoft' },
  // No store release yet: the source and how to build it.
  { name: 'iPhone & iPad', kind: 'phone', note: 'Build it yourself for now, with Xcode, onto your own iPhone or iPad (iOS 16 or later).', href: 'https://github.com/Element-3-Labs/lithium/tree/main/apps/ios', store: 'Build it yourself' },
  { name: 'Android phones & tablets', kind: 'phone', note: 'Build it yourself for now: the same APK as the TV app, for Android 8.0 or later.', href: 'https://github.com/Element-3-Labs/lithium/tree/main/apps/android', store: 'Build it yourself' },
  { name: 'macOS', kind: 'server-app', note: 'In the menu bar. Starts at login and updates itself.', href: '', store: 'Download for macOS' },
  { name: 'Windows', kind: 'server-app', note: 'In the system tray. Starts at login and updates itself.', href: '', store: 'Download for Windows' },
  { name: 'Linux', kind: 'server-app', note: 'AppImage and .deb, in the system tray. Starts at login.', href: '', store: 'Download for Linux' },
  { name: 'Linux', kind: 'server', note: 'For a NAS, a home server or a VPS. x64, arm64 and 32-bit Arm.', href: '', store: 'Download for Linux' },
  { name: 'macOS', kind: 'server', note: 'One archive: the server, FFmpeg and the web app.', href: '', store: 'Download for macOS' },
  { name: 'Windows', kind: 'server', note: 'One archive: the server, FFmpeg and the web app.', href: '', store: 'Download for Windows' },
  { name: 'Docker', kind: 'server', note: 'One image for x64, arm64 and 32-bit Arm.', href: '', store: 'Run with Docker' },
]

/** The Mac app through Homebrew, once the release has it (Element-3-Labs/homebrew-tap follows releases). */
const HOMEBREW = { label: 'Homebrew', href: '/docs/install/#the-desktop-app' }

export const downloads: Download[] = stores.map((d) => {
  const download = { ...d, ...released?.[`${d.kind}:${d.name}`] }
  return d.kind === 'desktop' && d.name === 'macOS' && download.href ? { ...download, alt: [...(download.alt ?? []), HOMEBREW] } : download
})
