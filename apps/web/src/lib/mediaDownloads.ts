import type { Schemas } from '@lithium/api-client'
import { formatBytes, unwrap } from '@lithium/core'
import { isDesktop } from './desktop'
import { absolute, api, entry } from './servers'
import { isTv } from './tv'

export type DownloadLink = Schemas['DownloadLink']

/** TVs, consoles and streaming sticks, from their browser's user agent: nowhere to keep a file. */
const TV_BROWSER = /SmartTV|SMART-TV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|AppleTV|\bAFT[A-Z]|CrKey|Android TV|GoogleTV|Xbox|PlayStation|Nintendo|Roku/i
export const tvBrowser = (userAgent: string) => TV_BROWSER.test(userAgent)

/**
 * Whether the person signed in to `server` may download from it here: never on a TV (TV mode, or
 * a TV's or console's own browser). An item's own `can_download` also counts its library and files.
 */
export const canDownload = (server: string) => !!entry(server)?.user?.can_download && !isTv() && !tvBrowser(navigator.userAgent)

/** The button's words: the size, and how many files a collection holds. */
export function downloadLabel(link: Pick<DownloadLink, 'size' | 'files'> | null): string {
  if (!link) return 'Download'
  if (link.files > 1) return `Download all · ${link.files} files, ${formatBytes(link.size)}`
  return `Download · ${formatBytes(link.size)}`
}

/** A link to download item `id` (its file, or a ZIP of a collection), valid 10 minutes. */
export const downloadLink = (server: string, id: number) => unwrap(api(server).POST('/api/v1/items/{id}/download', { params: { path: { id } } }))

/**
 * Downloads item `id`: the browser saves it (the link authorizes itself, so no sign-in travels
 * with it). The desktop app's web view can't save files: there, the default browser opens it.
 */
export async function download(server: string, id: number) {
  const link = await downloadLink(server, id)
  const url = absolute(link.url, server)
  if (isDesktop) {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('open_download', { url })
    return
  }
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = link.name
  anchor.hidden = true
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}
