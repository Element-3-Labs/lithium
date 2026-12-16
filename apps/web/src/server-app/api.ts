import { invoke } from '@tauri-apps/api/core'

export type Failure = { status: number; message: string }

/** A request to the server through the app, which adds its launch secret (backups, restore and jobs only). */
export function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return invoke<T>('server_api', { method, path, body: body ?? null })
}
export const failure = (e: unknown): Failure => (typeof e === 'object' && e && 'message' in e ? (e as Failure) : { status: 0, message: String(e) })
