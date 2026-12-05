// Store links: fill `href` when an app is published. An empty href shows "Coming soon".
// The desktop apps and the server link to the release the site was built for
// (PUBLIC_LITHIUM_VERSION, set by the lithium-production workflow).
export type Download = {
  name: string
  kind: 'desktop' | 'tv' | 'server'
  note: string
  href: string
  store: string
  /** Another file of the same app (Intel Macs, .deb). */
  alt?: { label: string; href: string }
}

const RELEASES = 'https://github.com/Element-3-Labs/lithium/releases'

/** The release files of `version` (Tauri's names: Lithium_<version>_<arch>.<ext>); none without a version. */
export function releaseLinks(version: string | undefined) {
  if (!version) return null
  const file = (name: string) => `${RELEASES}/download/v${version}/Lithium_${version}_${name}`
  return {
    macOS: { href: file('aarch64.dmg'), alt: { label: 'Intel Mac', href: file('x64.dmg') } },
    Windows: { href: file('x64_en-US.msi') },
    Linux: { href: file('amd64.AppImage'), alt: { label: '.deb', href: file('amd64.deb') } },
    Server: { href: `${RELEASES}/tag/v${version}` },
  } as Record<string, { href: string; alt?: Download['alt'] }>
}

const released = releaseLinks(import.meta.env.PUBLIC_LITHIUM_VERSION)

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
  { name: 'Server', kind: 'server', note: 'One binary or a Docker image, for a NAS, a home server or a VPS.', href: '', store: 'Get the server' },
]

export const downloads: Download[] = stores.map((d) => ({ ...d, ...released?.[d.name] }))
