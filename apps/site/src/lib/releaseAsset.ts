// What a release file is, from its name: the site's download clicks and the GitHub download
// totals (scripts/download-counts.mjs) both describe files this way.
export type ReleaseAsset = {
  app: 'desktop' | 'server-app' | 'server'
  platform: 'macos' | 'windows' | 'linux'
  arch: 'arm64' | 'x64' | 'arm'
  format: string
  version: string
}

const ARCH: Record<string, ReleaseAsset['arch']> = { aarch64: 'arm64', x64: 'x64', amd64: 'x64', x86_64: 'x64', armv7: 'arm' }
const DESKTOP: Record<string, ReleaseAsset['platform']> = { dmg: 'macos', msi: 'windows', AppImage: 'linux', deb: 'linux' }
const SERVER: Record<string, ReleaseAsset['platform']> = { 'apple-darwin': 'macos', 'pc-windows-msvc': 'windows', 'unknown-linux-gnu': 'linux', 'unknown-linux-gnueabihf': 'linux' }

/** `null` for anything that isn't an installer (desktop or Server app) or a server archive (signatures, updater files, latest.json). */
export function releaseAsset(file: string): ReleaseAsset | null {
  const desktop = /^Lithium_(\d[^_]*)_(aarch64|x64|amd64)(?:_en-US)?\.(dmg|msi|AppImage|deb)$/.exec(file)
  if (desktop) {
    const [, version, arch, format] = desktop
    return { app: 'desktop', platform: DESKTOP[format!]!, arch: ARCH[arch!]!, format: format!, version: version! }
  }
  const serverApp = /^Lithium-Server_(\d[^_]*)_(aarch64|x86_64)-(apple-darwin|pc-windows-msvc|unknown-linux-gnu)\.(dmg|msi|AppImage|deb)$/.exec(file)
  if (serverApp) {
    const [, version, arch, target, format] = serverApp
    return { app: 'server-app', platform: SERVER[target!]!, arch: ARCH[arch!]!, format: format!, version: version! }
  }
  const server = /^lithium-server-(\d[^-]*)-(aarch64|x86_64|armv7)-(apple-darwin|pc-windows-msvc|unknown-linux-gnu|unknown-linux-gnueabihf)\.(tar\.gz|zip)$/.exec(file)
  if (server) {
    const [, version, arch, target, format] = server
    return { app: 'server', platform: SERVER[target!]!, arch: ARCH[arch!]!, format: format!, version: version! }
  }
  return null
}
