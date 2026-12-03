import { isDesktop } from '@/lib/desktop'
import { createStore } from '@/lib/store'

/** What can show a system notification. */
export type NotificationGroup = 'playback' | 'downloads' | 'library' | 'requests'

/** This device's system notifications: on at all, when, and which groups. */
export type NotificationSettings = { on: boolean; when: 'background' | 'always' } & Record<NotificationGroup, boolean>

const KEY = 'lithium-notifications'
export const GROUPS: NotificationGroup[] = ['playback', 'downloads', 'library', 'requests']
// Off until turned on: it needs the system's permission.
const DEFAULTS: NotificationSettings = { on: false, when: 'background', playback: true, downloads: true, library: true, requests: true }

export function parseNotifications(raw: string | null): NotificationSettings {
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<NotificationSettings>) : {}
    const flag = (key: 'on' | NotificationGroup) => (typeof saved[key] === 'boolean' ? saved[key] : DEFAULTS[key])
    return {
      on: flag('on'),
      when: saved.when === 'always' ? 'always' : 'background',
      playback: flag('playback'),
      downloads: flag('downloads'),
      library: flag('library'),
      requests: flag('requests'),
    }
  } catch {
    return DEFAULTS
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export const notifications = createStore<NotificationSettings>(parseNotifications(read()))

export function setNotifications(change: Partial<NotificationSettings>) {
  notifications.set((n) => ({ ...n, ...change }))
  try {
    localStorage.setItem(KEY, JSON.stringify(notifications.get()))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

/** Whether a notification of `group` shows now: on, its group on, and the app not in front (unless always). */
export function shouldNotify(settings: NotificationSettings, group: NotificationGroup, inFront: boolean): boolean {
  return settings.on && settings[group] && (settings.when === 'always' || !inFront)
}

const inFront = () => typeof document !== 'undefined' && !document.hidden && document.hasFocus()

/** Whether this device can show system notifications at all. */
export const notificationsSupported = () => isDesktop || (typeof window !== 'undefined' && 'Notification' in window)

/** Asks the system for permission; `true` once granted. */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    if (isDesktop) {
      // The app's own command: macOS's current notifications (see apps/desktop/src-tauri/src/notify.rs).
      const { invoke } = await import('@tauri-apps/api/core')
      return await invoke<boolean>('notification_permission')
    }
    if (!('Notification' in window)) return false
    return Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

/**
 * Shows a system notification of `group`, if this device's settings want it now. `tag` replaces
 * the previous one with the same tag (a new track replaces the last), where the system allows.
 */
export async function notify(group: NotificationGroup, message: { title: string; body?: string; icon?: string; tag?: string }) {
  if (!shouldNotify(notifications.get(), group, inFront())) return
  try {
    if (isDesktop) {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('notify', { title: message.title, body: message.body ?? null, tag: message.tag ?? group })
      return
    }
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    new Notification(message.title, { body: message.body, icon: message.icon, tag: message.tag ?? group, silent: true })
  } catch {
    // Notifications refused or unavailable: nothing shows, playback goes on.
  }
}

// The desktop app asks again at start when they're on: a new app identity (a dev run, an update)
// needs the permission once, and asking again answers at once.
if (isDesktop && notifications.get().on) void requestNotificationPermission()
