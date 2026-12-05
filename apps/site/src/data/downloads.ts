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

/**
 * The release files of `version` (Tauri's names: Lithium_<version>_<arch>.<ext>); none without a
 * version. With `assets` (the release's file names), only files it has are linked.
 */
export function releaseLinks(version: string | undefined, assets?: string[]) {
  if (!version) return null
  const name = (arch: string) => `Lithium_${version}_${arch}`
  const file = (arch: string) => (!assets || assets.includes(name(arch)) ? `${RELEASES}/download/v${version}/${name(arch)}` : '')
  const links: Record<string, { href: string; alt?: Download['alt'] }> = {
    Server: { href: `${RELEASES}/tag/v${version}` },
  }
  const mac = file('aarch64.dmg')
  const intel = file('x64.dmg')
  if (mac || intel) links.macOS = { href: mac || intel, alt: mac && intel ? { label: 'Intel Mac', href: intel } : undefined }
  if (file('x64_en-US.msi')) links.Windows = { href: file('x64_en-US.msi') }
  const image = file('amd64.AppImage')
  const deb = file('amd64.deb')
  if (image || deb) links.Linux = { href: image || deb, alt: image && deb ? { label: '.deb', href: deb } : undefined }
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
  { name: 'Server', kind: 'server', note: 'One binary or a Docker image, for a NAS, a home server or a VPS.', href: '', store: 'Get the server' },
]

export const downloads: Download[] = stores.map((d) => ({ ...d, ...released?.[d.name] }))
