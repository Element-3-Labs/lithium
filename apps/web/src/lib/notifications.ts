import { isDesktop } from '@/lib/desktop'
import { createStore } from '@/lib/store'

/** What this device shows on its own; `server` is the person's notifications, sent to its This device channel. */
export type NotificationGroup = 'playback' | 'casting' | 'server'

/** This device's own system notifications: on at all, when, and which groups. */
export type NotificationSettings = { on: boolean; when: 'background' | 'always'; playback: boolean; casting: boolean }

const KEY = 'lithium-notifications'
// Off until turned on: it needs the system's permission.
const DEFAULTS: NotificationSettings = { on: false, when: 'background', playback: true, casting: true }

/** Groups this device had before they became the server's notifications. */
const LEGACY = ['downloads', 'library', 'requests'] as const

export function parseNotifications(raw: string | null): NotificationSettings {
  try {
    const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    const flag = (key: string, fallback: boolean) => (typeof saved[key] === 'boolean' ? (saved[key] as boolean) : fallback)
    return {
      on: flag('on', DEFAULTS.on),
      when: saved.when === 'always' ? 'always' : 'background',
      playback: flag('playback', true),
      // Casting was part of "Requests and casting".
      casting: flag('casting', flag('requests', true)),
    }
  } catch {
    return DEFAULTS
  }
}

/** Whether saved settings from before had downloads, library or request pop-ups showing. */
export function hadServerGroups(raw: string | null): boolean {
  try {
    const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    return saved.on === true && LEGACY.some((key) => saved[key] !== false)
  } catch {
    return false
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

/**
 * Whether a notification of `group` shows now: the app not in front (unless always), and for the
 * device's own groups, on with the group on. The person's own come when they added This device.
 */
export function shouldNotify(settings: NotificationSettings, group: NotificationGroup, inFront: boolean): boolean {
  const wanted = group === 'server' || (settings.on && settings[group])
  return wanted && (settings.when === 'always' || !inFront)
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

/**
 * Once: a device that showed downloads, library or request pop-ups gets a This device channel on
 * each server (`add`), and the old switches go.
 */
export async function moveServerGroups(add: () => Promise<void>) {
  const raw = read()
  if (!raw || !LEGACY.some((key) => raw.includes(`"${key}"`))) return
  if (hadServerGroups(raw)) await add()
  setNotifications({})
}
