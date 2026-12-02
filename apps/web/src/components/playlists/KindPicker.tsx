import { KIND_LABELS } from '@/lib/playlists'

const KINDS = Object.keys(KIND_LABELS)

/** The kinds a playlist takes, as checkboxes; `null` (all checked) takes anything. */
export default function KindPicker({ value, onChange, disabled }: { value: string[] | null; onChange: (kinds: string[] | null) => void; disabled?: boolean }) {
  const checked = value ?? KINDS
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 text-sm font-medium">What it takes</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {KINDS.map((kind) => (
          <label key={kind} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={checked.includes(kind)}
              onChange={(event) => {
                const next = event.target.checked ? [...checked, kind] : checked.filter((k) => k !== kind)
                // Everything (or, while choosing, nothing) means anything.
                onChange(next.length === KINDS.length || next.length === 0 ? null : next)
              }}
              className="size-4 accent-[var(--primary)]"
            />
            {KIND_LABELS[kind]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
