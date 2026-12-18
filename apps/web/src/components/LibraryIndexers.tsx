import type { Schemas } from '@lithium/api-client'
import { MEDIA_TYPES, servesKind } from '@/lib/indexerMedia'

/**
 * The indexers a library's titles are searched on: all (null) or only those checked. A streaming
 * library only takes indexers that allow streaming.
 */
export default function LibraryIndexers({
  indexers,
  value,
  onChange,
  kind,
  streaming,
}: {
  indexers: Schemas['Indexer'][]
  value: number[] | null
  onChange: (ids: number[] | null) => void
  kind: string
  streaming: boolean
}) {
  const typeLabel = MEDIA_TYPES.find((t) => t.kind === kind)?.label.toLowerCase() ?? kind
  const usable = (i: Schemas['Indexer']) => i.enabled && (!streaming || i.allow_streaming) && servesKind(i.media, kind)
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-medium">Indexers</legend>
      <label className="flex cursor-pointer items-center gap-3">
        <input type="radio" name="library-indexers" checked={value === null} onChange={() => onChange(null)} className="size-4 accent-[var(--primary)]" />
        <span>
          All indexers
          <span className="block text-sm text-muted-foreground">
            {streaming ? 'Those that allow streaming, including the ones you add later.' : 'Those used for ' + typeLabel + ', including the ones you add later.'}
          </span>
        </span>
      </label>
      <label className="flex cursor-pointer items-center gap-3">
        <input type="radio" name="library-indexers" checked={value !== null} onChange={() => onChange(indexers.filter(usable).map((i) => i.id))} className="size-4 accent-[var(--primary)]" />
        Only these
      </label>
      {value !== null && (
        <div className="ml-7 flex flex-col gap-2">
          {indexers.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={value.includes(i.id)}
                disabled={streaming && !i.allow_streaming && !value.includes(i.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, i.id] : value.filter((id) => id !== i.id))}
                className="size-4 accent-[var(--primary)]"
              />
              {i.name}
              <span className="text-muted-foreground">
                {i.kind === 'cardigann' ? 'Site' : 'Feed'}
                {i.enabled ? '' : ' (off)'}
                {streaming && !i.allow_streaming ? ' (doesn’t allow streaming)' : ''}
                {servesKind(i.media, kind) ? '' : ` (not used for ${typeLabel})`}
              </span>
            </label>
          ))}
          {!value.some((id) => indexers.some((i) => i.id === id && usable(i))) && (
            <p className="text-sm text-warning" role="status">
              This library has no indexer to search: its titles wait until you choose one.
            </p>
          )}
        </div>
      )}
    </fieldset>
  )
}
