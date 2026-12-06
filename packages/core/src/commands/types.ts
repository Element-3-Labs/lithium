import type { ApiClient, Schemas } from '@lithium/api-client'

/**
 * The command catalog: what the palette and Raycast both offer, as plain rows. A command runs
 * (and answers in words) or opens a list of commands; the palette and Raycast only draw them.
 */

/** Icons by name; each app maps them to its own set. */
export type IconName =
  | 'play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'shuffle'
  | 'repeat'
  | 'louder'
  | 'softer'
  | 'stop'
  | 'queue'
  | 'clear'
  | 'devices'
  | 'download'
  | 'request'
  | 'jobs'
  | 'gauge'
  | 'library'
  | 'wanted'
  | 'movie'
  | 'show'
  | 'music'
  | 'check'
  | 'refuse'
  | 'remove'
  | 'top'
  | 'refresh'
  | 'continue'
  | 'recent'
  | 'open'
  | 'add'

export type Command = {
  id: string
  label: string
  /** The heading it shows under. */
  group: string
  /** Muted words beside the label: who, which kind, which server. */
  hint?: string
  /** On the right: a percentage and speed, a gauge's value. */
  detail?: string
  /** 0 to 1, for a bar. */
  progress?: number
  icon?: IconName
  /** A title's poster: its server and image URL. */
  poster?: { server: string; url: string | null }
  /** A library title: apps with richer title actions of their own use them. */
  title?: { server: string; item: Schemas['Item'] }
  /** Asks this before running ("Remove the files too?"). */
  confirm?: string
  /** It removes or replaces something. */
  danger?: boolean
  /** Asks for words first; `run` gets them (empty when optional and left blank). */
  ask?: { label: string; placeholder?: string; optional?: boolean }
  /** It acts on what plays (the player, the queue, a title to play): the palette or launcher closes after. */
  closes?: boolean
  /** Does it; resolves to what to tell the person, rejects with why it failed. */
  run?: (answer?: string) => Promise<string>
  /** The commands it leads to; `query` is what's typed when `searches` is set. */
  open?: (query: string) => Promise<Command[]>
  /** Its list depends on what's typed (asked again as it changes), not just filtered by it. */
  searches?: boolean
  /** Its list is asked again this often (ms) while shown. */
  live?: number
}

/** A server the person is signed in to. */
export type CatalogServer = {
  /** Its public key, as in `s-<key>-<id>` references. */
  key: string
  name: string
  admin: boolean
  api: ApiClient
}

export type AppCommand = Schemas['AppCommand']
export type AppPlaying = Schemas['AppPlaying']

/** The app that plays: this app itself (the palette), or the one Raycast controls. */
export type Target = {
  /** The server it's reached through: other apps are listed there. */
  server: string
  /** Its id in `/apps` there, when it's another app. */
  id?: number
  /** Runs a command there; resolves to its answer, rejects with why not. */
  send: (command: AppCommand) => Promise<string>
  /** What plays there now. */
  playing: () => Promise<AppPlaying | null>
}

export type Ctx = {
  servers: CatalogServer[]
  /** None: no app to play in (Raycast with no app open). */
  app: Target | null
}
