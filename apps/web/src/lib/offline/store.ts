import { type PluginListenerHandle, registerPlugin } from '@capacitor/core'
import { shell } from '@/lib/connection'
import { isDesktop } from '@/lib/desktop'

/**
 * Where this device keeps offline files. One interface over the platform's storage: the browser's
 * private file system (OPFS) in browsers and the TV apps; files on disk, served by a small local
 * server, in the desktop app; files in the app's folder in the iPhone, iPad and Android apps.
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

/**
 * The Tauri app's store: plain files in the app's data folder (as big as the disk allows),
 * downloaded by the app and played from its small server on 127.0.0.1, which players read like
 * the Lithium server (WebKit won't play every file from the web view's own storage).
 */
export class NativeStore implements OfflineStore {
  private base: Promise<string> | null = null

  private async call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    const { invoke } = await import('@tauri-apps/api/core')
    try {
      return await invoke<T>(command, args)
    } catch (e) {
      throw new Error(typeof e === 'string' ? e : String(e))
    }
  }

  async put(name: string, url: string, size: number, onBytes: (bytes: number) => void, signal?: AbortSignal) {
    const { listen } = await import('@tauri-apps/api/event')
    const unlisten = await listen<{ name: string; bytes: number }>('offline-progress', (event) => {
      if (event.payload.name === name) onBytes(event.payload.bytes)
    })
    const stop = () => void this.call('offline_cancel', { name })
    signal?.addEventListener('abort', stop)
    try {
      signal?.throwIfAborted()
      await this.call('offline_put', { name, url, size })
    } finally {
      signal?.removeEventListener('abort', stop)
      unlisten()
    }
  }

  async url(name: string, size: number, type: string) {
    if ((await this.bytes(name)) !== size) return null
    this.base ??= this.call<string>('offline_base').catch((e) => {
      this.base = null
      throw e
    })
    return `${await this.base}${encodeURIComponent(name)}${type ? `?type=${encodeURIComponent(type)}` : ''}`
  }

  bytes(name: string) {
    return this.call<number>('offline_bytes', { name }).catch(() => 0)
  }

  remove(name: string) {
    return this.call<void>('offline_remove', { name })
  }

  usage() {
    return this.call<{ used: number; free: number | null }>('offline_usage')
  }
}

/** The phone apps' files: apps/ios SceneDelegate.swift and apps/android OfflinePlugin.java (`OfflinePlugin`). */
type OfflinePlugin = {
  put(options: { name: string; url: string; size: number }): Promise<void>
  cancel(options: { name: string }): Promise<void>
  bytes(options: { name: string }): Promise<{ bytes: number }>
  remove(options: { name: string }): Promise<void>
  usage(): Promise<{ used: number; free: number | null }>
  link(options: { name: string; ext: string }): Promise<{ url: string }>
  addListener(event: 'progress', listener: (event: { name: string; bytes: number }) => void): Promise<PluginListenerHandle>
}

/** A file's extension by its type: the web view types the files it serves by their extension. */
const EXTENSIONS: Record<string, string> = { 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/flac': 'flac', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'text/vtt': 'vtt' }

/**
 * The iPhone, iPad and Android apps' store: plain files in the app's folder, downloaded by the app and
 * played from Capacitor's file URLs on iOS (WebKit's own storage didn't keep big files there reliably),
 * from a local server on Android (ExoPlayer plays them too).
 */
export class CapacitorStore implements OfflineStore {
  private plugin = registerPlugin<OfflinePlugin>('Offline')

  async put(name: string, url: string, size: number, onBytes: (bytes: number) => void, signal?: AbortSignal) {
    const listener = await this.plugin.addListener('progress', (event) => event.name === name && onBytes(event.bytes))
    const stop = () => void this.plugin.cancel({ name })
    signal?.addEventListener('abort', stop)
    try {
      signal?.throwIfAborted()
      await this.plugin.put({ name, url, size })
    } finally {
      signal?.removeEventListener('abort', stop)
      void listener.remove()
    }
  }

  async url(name: string, size: number, type: string) {
    if ((await this.bytes(name)) !== size) return null
    return (await this.plugin.link({ name, ext: EXTENSIONS[type] ?? 'mp4' }).catch(() => null))?.url ?? null
  }

  bytes(name: string) {
    return this.plugin.bytes({ name }).then((r) => r.bytes, () => 0)
  }

  remove(name: string) {
    return this.plugin.remove({ name })
  }

  usage() {
    return this.plugin.usage()
  }
}

/** Copies kept in the web view's storage before the app had its own: cleared once, the next sync fetches them again into the app's. */
async function dropOpfsCopies() {
  const DONE = 'lithium-offline-opfs-cleared'
  try {
    if (localStorage.getItem(DONE)) return
    const root = await navigator.storage?.getDirectory?.()
    await root?.removeEntry('offline', { recursive: true }).catch(() => {})
    localStorage.setItem(DONE, '1')
  } catch {
    // Storage off or unavailable: nothing to clear.
  }
}

let current: OfflineStore | null = null
/** This device's store: the app's own in the Tauri app, else the browser's. Null when the platform has none. */
export function offlineStore(): OfflineStore | null {
  if (current) return current
  if (isDesktop) {
    current = new NativeStore()
    void dropOpfsCopies()
  } else if (shell()?.platform === 'ios' || shell()?.platform === 'android') {
    // The app's own files: ExoPlayer can't read the web view's (a blob: URL means nothing to it).
    current = new CapacitorStore()
    void dropOpfsCopies()
  } else if (opfsWritable()) current = new OpfsStore()
  return current
}

/**
 * The browser's private files, written in place: Safari before 26 (and older TV browsers) have the
 * folder but can't write a file in it, so there Keep offline isn't offered at all.
 */
export function opfsWritable(): boolean {
  return typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage && typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype
}

/** A leaf's file name on the device. */
export const fileName = (server: string, itemId: number, version: string) => `${server}-${itemId}-${version}`.replace(/[^\w.-]/g, '_')
