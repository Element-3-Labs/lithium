// Store links: fill `href` when an app is published. An empty href shows "Coming soon".
// The desktop apps and the server archives link to the release the site was built for
// (PUBLIC_LITHIUM_VERSION, set by the lithium-production workflow).
export type Download = {
  name: string
  kind: 'desktop' | 'tv' | 'server'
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
  const server = (triple: string) => url(`lithium-server-${version}-${triple}.${triple.includes('windows') ? 'zip' : 'tar.gz'}`)
  const links: Record<string, { href: string; alt?: Download['alt'] }> = {}
  // The first present file is the button, the others become extra links.
  const add = (name: string, files: [label: string, href: string][]) => {
    const [first, ...rest] = files.filter(([, href]) => href)
    if (!first) return
    links[name] = { href: first[1], ...(rest.length && { alt: rest.map(([label, href]) => ({ label, href })) }) }
  }
  add('macOS', [['Apple silicon', file('aarch64.dmg')], ['Intel Mac', file('x64.dmg')]])
  add('Windows', [['x64', file('x64_en-US.msi')]])
  add('Linux', [['AppImage', file('amd64.AppImage')], ['.deb', file('amd64.deb')]])
  add('Linux server', [
    ['x64', server('x86_64-unknown-linux-gnu')],
    ['arm64', server('aarch64-unknown-linux-gnu')],
    ['32-bit Arm', server('armv7-unknown-linux-gnueabihf')],
  ])
  add('macOS server', [['Apple silicon', server('aarch64-apple-darwin')], ['Intel Mac', server('x86_64-apple-darwin')]])
  add('Windows server', [['x64', server('x86_64-pc-windows-msvc')], ['Windows on Arm', server('aarch64-pc-windows-msvc')]])
  links.Docker = { href: '/docs/install/#docker' }
  return links
}

const assets = import.meta.env.PUBLIC_LITHIUM_ASSETS as string | undefined
const released = releaseLinks(import.meta.env.PUBLIC_LITHIUM_VERSION, assets ? assets.split(',') : undefined)

const stores: Download[] = [
  { name: 'macOS', kind: 'desktop', note: 'Runs a server on your Mac, or connects to one.', href: '', store: 'Download for macOS' },
  { name: 'Windows', kind: 'desktop', note: 'Runs a server on your PC, or connects to one.', href: '', store: 'Download for Windows' },
  { name: 'Linux', kind: 'desktop', note: 'AppImage and .deb. Runs a server, or connects to one.', href: '', store: 'Download for Linux' },
  { name: 'Android TV & Google TV', kind: 'tv', note: 'For Android TV, Google TV and NVIDIA Shield.', href: '', store: 'Get it on Google Play' },
  { name: 'Fire TV', kind: 'tv', note: 'For Fire TV sticks and Fire TV televisions.', href: '', store: 'Get it on Amazon Appstore' },
  { name: 'Apple TV', kind: 'tv', note: 'For Apple TV HD and 4K.', href: '', store: 'Download on the App Store' },
  { name: 'Samsung TV', kind: 'tv', note: 'For Samsung Smart TVs (Tizen).', href: '', store: 'Get it on Samsung Apps' },
  { name: 'LG TV', kind: 'tv', note: 'For LG Smart TVs (webOS).', href: '', store: 'Get it on LG Content Store' },
  { name: 'Xbox', kind: 'tv', note: 'For Xbox Series X|S and Xbox One.', href: '', store: 'Get it from Microsoft' },
  { name: 'Linux server', kind: 'server', note: 'For a NAS, a home server or a VPS. x64, arm64 and 32-bit Arm.', href: '', store: 'Download for Linux' },
  { name: 'macOS server', kind: 'server', note: 'The server alone, for a Mac that stays on.', href: '', store: 'Download for macOS' },
  { name: 'Windows server', kind: 'server', note: 'The server alone, for a PC that stays on.', href: '', store: 'Download for Windows' },
  { name: 'Docker', kind: 'server', note: 'One image for x64, arm64 and 32-bit Arm.', href: '', store: 'Run with Docker' },
]

export const downloads: Download[] = stores.map((d) => ({ ...d, ...released?.[d.name] }))
