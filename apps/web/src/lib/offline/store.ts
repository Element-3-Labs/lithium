/**
 * Where this device keeps offline files. One interface over the platform's storage: the browser's
 * private file system (OPFS) here; the desktop and Android apps add their own.
 */
export interface OfflineStore {
  /** Downloads `url` into `name`, resuming what's there; reports the bytes held so far. */
  put(name: string, url: string, size: number, onBytes: (bytes: number) => void, signal?: AbortSignal): Promise<void>
  /**
   * A URL the player plays the file from, typed as `type` (WebKit won't play media of no type);
   * null when it isn't there whole (not `size` bytes).
   */
  url(name: string, size: number, type: string): Promise<string | null>
  /** Bytes of the file on the device (0 when it isn't there). */
  bytes(name: string): Promise<number>
  remove(name: string): Promise<void>
  /** Bytes used by offline files, and bytes still free for them (null: unknown). */
  usage(): Promise<{ used: number; free: number | null }>
}

/** How much is gathered before each write to disk. */
const WRITE_BLOCK = 8 * 1024 * 1024

/** The browser's origin private file system: files the page writes and reads, kept on disk. */
export class OpfsStore implements OfflineStore {
  private dir(): Promise<FileSystemDirectoryHandle> {
    return navigator.storage.getDirectory().then((root) => root.getDirectoryHandle('offline', { create: true }))
  }

  async put(name: string, url: string, size: number, onBytes: (bytes: number) => void, signal?: AbortSignal) {
    const dir = await this.dir()
    const handle = await dir.getFileHandle(name, { create: true })
    let held = (await handle.getFile()).size
    if (held > size) held = 0
    if (held === size) return onBytes(held)
    // Ask the browser to keep these files when space runs low (it may still refuse).
    void navigator.storage.persist().catch(() => false)
    const response = await fetch(url, { headers: held ? { range: `bytes=${held}-` } : {}, signal })
    if (!response.ok || !response.body) throw new Error(`the server answered ${response.status}`)
    // A server that ignores the range sends everything again.
    if (held && response.status !== 206) held = 0
    const writer = await handle.createWritable({ keepExistingData: held > 0 })
    try {
      await writer.seek(held)
      const reader = response.body.getReader()
      // The network gives small chunks: they're written a few megabytes at a time, and the page
      // hears of them a few times a second, not for every chunk.
      let pending: Uint8Array[] = []
      let pendingBytes = 0
      let told = 0
      const flush = async () => {
        if (!pendingBytes) return
        const block = new Uint8Array(pendingBytes)
        let at = 0
        for (const chunk of pending) {
          block.set(chunk, at)
          at += chunk.byteLength
        }
        await writer.write(block)
        held += pendingBytes
        pending = []
        pendingBytes = 0
        onBytes(held)
      }
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        pending.push(value)
        pendingBytes += value.byteLength
        if (pendingBytes >= WRITE_BLOCK) await flush()
        else if (Date.now() - told > 250) {
          told = Date.now()
          onBytes(held + pendingBytes)
        }
      }
      await flush()
    } finally {
      await writer.close()
    }
    if (held !== size) throw new Error('the download stopped early')
  }

  async url(name: string, size: number, type: string) {
    try {
      const file = await (await (await this.dir()).getFileHandle(name)).getFile()
      if (file.size !== size) return null
      return URL.createObjectURL(type ? file.slice(0, file.size, type) : file)
    } catch {
      return null
    }
  }

  async bytes(name: string) {
    try {
      return (await (await (await this.dir()).getFileHandle(name)).getFile()).size
    } catch {
      return 0
    }
  }

  async remove(name: string) {
    await (await this.dir()).removeEntry(name).catch(() => {})
  }

  async usage() {
    const estimate = await navigator.storage.estimate()
    let used = 0
    // TypeScript's DOM types lack the directory's async iteration (browsers have it).
    const entries = (await this.dir()) as unknown as AsyncIterable<[string, FileSystemHandle]>
    for await (const [, handle] of entries) if (handle.kind === 'file') used += (await (handle as FileSystemFileHandle).getFile()).size
    return { used, free: estimate.quota != null && estimate.usage != null ? estimate.quota - estimate.usage : null }
  }
}

let current: OfflineStore | null = null
/** This device's store (the browser's for now). Null when the platform has none. */
export function offlineStore(): OfflineStore | null {
  if (current) return current
  if (typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage) current = new OpfsStore()
  return current
}

/** A leaf's file name on the device. */
export const fileName = (server: string, itemId: number, version: string) => `${server}-${itemId}-${version}`.replace(/[^\w.-]/g, '_')
