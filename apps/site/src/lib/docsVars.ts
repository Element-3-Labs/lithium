// "Your server" in the docs: the values commands and endpoints are written with. Pure, so the
// build (fillHtml) and the page's script (DocsSettings) share it.

export const PLATFORMS = [
  { triple: 'x86_64-unknown-linux-gnu', label: 'Linux x64' },
  { triple: 'aarch64-unknown-linux-gnu', label: 'Linux arm64' },
  { triple: 'armv7-unknown-linux-gnueabihf', label: 'Linux 32-bit Arm' },
  { triple: 'aarch64-apple-darwin', label: 'macOS, Apple silicon' },
  { triple: 'x86_64-apple-darwin', label: 'macOS, Intel' },
  { triple: 'x86_64-pc-windows-msvc', label: 'Windows x64' },
  { triple: 'aarch64-pc-windows-msvc', label: 'Windows on Arm' },
] as const

export const NAMES = ['server', 'ws', 'host', 'token', 'archive'] as const
export type Name = (typeof NAMES)[number]
export type Settings = { server?: string; token?: string; platform?: string }

const DEFAULT_SERVER = 'http://localhost:8730'
const EXAMPLE_HOST = 'den.example.com'

/** An address as typed (`192.168.1.10`, `https://media.example.com/`) as an origin, or null. */
export function normalizeServer(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  // `host:8730` is a host and port; `name:` followed by anything else (`javascript:…`) is a scheme.
  const schemed = text.includes('://') || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)
  if (schemed && !/^https?:\/\//i.test(text)) return null
  let url: URL
  try {
    url = new URL(schemed ? text : `http://${text}`)
  } catch {
    return null
  }
  if (!url.hostname) return null
  // A bare address gets the server's default port; one with a scheme is taken as written.
  if (!schemed && !url.port) url.port = '8730'
  return url.origin
}

/** A domain someone could add a TXT record to (not an IP address or a local name). */
const isDomain = (host: string) => host.includes('.') && !/^[\d.]+$/.test(host) && !host.startsWith('[') && !host.endsWith('.local')

export function values(settings: Settings, version = '<version>'): Record<Name, string> {
  const server = (settings.server && normalizeServer(settings.server)) || DEFAULT_SERVER
  const url = new URL(server)
  const platform = PLATFORMS.find((p) => p.triple === settings.platform) ?? PLATFORMS[0]
  return {
    server,
    ws: server.replace(/^http/, 'ws'),
    host: isDomain(url.hostname) ? url.hostname : EXAMPLE_HOST,
    token: settings.token?.trim() || 'lit_…',
    archive: `lithium-server-${version}-${platform.triple}`,
  }
}

/** The platform to start with, from the browser's user agent. */
export function detectPlatform(userAgent: string): string {
  if (/Mac/i.test(userAgent) && !/iPhone|iPad/i.test(userAgent)) return 'aarch64-apple-darwin'
  if (/Windows/i.test(userAgent)) return 'x86_64-pc-windows-msvc'
  return 'x86_64-unknown-linux-gnu'
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Rendered docs HTML with each `{{name}}` as a span DocsSettings fills in, showing `defaults` until then. */
export function fillHtml(html: string, defaults: Record<Name, string>): string {
  return html.replace(new RegExp(`\\{\\{(${NAMES.join('|')})\\}\\}`, 'g'), (_, name: Name) => `<span data-var="${name}" class="var">${escapeHtml(defaults[name])}</span>`)
}
