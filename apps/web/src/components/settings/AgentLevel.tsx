import type { Schemas } from '@lithium/api-client'

export type Scope = Schemas['Scope']

/** What an agent's token may do: the levels of Agents & API and of connecting an agent. */
export const LEVELS: { value: Scope; label: string; description: string }[] = [
  { value: 'read', label: 'Look only', description: 'See your libraries, playlists, requests and open apps.' },
  { value: 'control', label: 'Everyday use', description: 'Also play, make playlists, rate, request titles and drive your open apps. The one Home Assistant needs.' },
  { value: 'manage', label: 'Run the server', description: 'Also downloads, requests to decide, jobs, scans and the wanted list. Not settings, people or libraries.' },
  { value: 'full', label: 'Everything you can do', description: 'Also change settings, libraries and downloads, as you can.' },
]

export const EXPIRY = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: 'A year' },
  { value: 'never', label: 'Never' },
]

/** `expires_days` for an `EXPIRY` value. */
export const expiresDays = (value: string) => (value === 'never' ? null : Number(value))

/** The level radios; `manage` only when `admin`. */
export function LevelChoice({ value, onChange, admin }: { value: Scope; onChange: (scope: Scope) => void; admin: boolean }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">What it may do</legend>
      {LEVELS.filter((level) => level.value !== 'manage' || admin).map((level) => (
        <label key={level.value} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 hover:bg-foreground/5 has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <input type="radio" name="scope" value={level.value} checked={value === level.value} onChange={() => onChange(level.value)} className="mt-1 size-4 accent-primary" />
          <span>
            <span className="block">{level.label}</span>
            <span className="block text-sm text-muted-foreground">{level.description}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
