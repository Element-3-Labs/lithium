import { formatEta, plural, timeAgo } from '@lithium/core'
import { useEvents } from '@/lib/events'
import { type Library, libraryRef, useLibraries } from '@/lib/libraries'
import { track } from '@/lib/progress'
import { createStore } from '@/lib/store'
import StartsAfter from '@/components/StartsAfter'
import { cn } from '@/lib/utils'

/** Files left to move while a library is being organized, from the server's events (shared by all cards). */
const organizing = createStore<Record<string, number>>({})

/** One plain sentence about how a library is doing. */
export default function LibraryStatus({ library }: { library: Library }) {
  const ref = libraryRef(library)
  const { progress } = useLibraries()
  const counts = progress[ref]
  const left = organizing.use()[ref]
  useEvents((event) => {
    if (event.server !== library.server || event.data?.library_id !== library.id) return
    if (event.type === 'organize.progress') organizing.set((o) => ({ ...o, [ref]: event.data.remaining as number }))
    if (event.type === 'organize.finished') organizing.set(({ [ref]: _done, ...rest }) => rest)
  })
  // The task under way and how many items it has left, for its bar and time estimate.
  const task = ((): [string, number] | null => {
    if (library.scanning) return counts ? ['scan', counts.found - counts.processed] : null
    if (left !== undefined) return ['organize', left]
    if (library.stats.artwork_moving > 0) return ['artwork', library.stats.artwork_moving]
    if (library.stats.metadata_refreshing > 0) return ['refresh', library.stats.metadata_refreshing]
    if ((library.stats.linked_fetching ?? 0) > 0) return ['linked', library.stats.linked_fetching]
    if (library.stats.metadata_pending > 0) return ['pending', library.stats.metadata_pending]
    if (library.stats.images_generating > 0) return ['pictures', library.stats.images_generating]
    if (library.stats.genres_reading > 0) return ['genres', library.stats.genres_reading]
    return null
  })()
  const countdown = task ? track(`${ref}:${task[0]}`, task[1]) : null
  // Found and added counts are exact while scanning; other tasks count down from where they began.
  const percent = library.scanning ? (counts && counts.found ? (counts.processed / counts.found) * 100 : null) : (countdown?.percent ?? null)
  // Movies waiting for a TMDB key don't move: no bar until something gets done.
  const stalled = task?.[0] === 'pending' && library.kind === 'movies' && !countdown?.percent
  const busy = library.scanning || (task !== null && !stalled)
  const eta = countdown?.eta != null ? formatEta(countdown.eta) : ''

  const status = ((): { tone: string; text: string } => {
    if (library.scanning) {
      const c = counts
      if (!c) return { tone: 'text-info', text: 'Looking through your folders…' }
      if (c.processed >= c.found) return { tone: 'text-info', text: `Found ${plural(c.found, 'file')} · finishing up…` }
      return { tone: 'text-info', text: `Found ${plural(c.found, 'file')} · added ${c.processed.toLocaleString('en-US')} so far` }
    }
    if (left !== undefined) return { tone: 'text-info', text: `Organizing · ${plural(left, 'file')} left` }
    if (library.source === 'indexers') {
      if (library.last_scan_error) return { tone: 'text-danger', text: `Titles not refreshed: ${library.last_scan_error}. Its titles are kept.` }
      if (library.stats.item_count === 0)
        return { tone: 'text-muted-foreground', text: library.last_scan_at ? 'No title with a release yet: they show up as your indexers have them.' : 'Gathering titles…' }
      return { tone: 'text-success', text: library.last_scan_at ? `Up to date · titles refreshed ${timeAgo(library.last_scan_at)}` : 'Up to date' }
    }
    // Radio has no folders: it is never scanned, its stations play live.
    if (library.kind === 'radio')
      return library.stats.item_count + (library.stats.mix_count ?? 0) === 0
        ? { tone: 'text-muted-foreground', text: 'No stations or radios yet: add one from the library.' }
        : { tone: 'text-success', text: 'Ready to listen' }
    // e.g. "Offline: can't reach /Volumes/Walter/Movies"; the server retries on its own.
    if (library.last_scan_error) return { tone: 'text-danger', text: `${library.last_scan_error}. Its items are kept.` }
    if (!library.last_scan_at) return { tone: 'text-info', text: 'Waiting for the first scan…' }
    if (library.stats.artwork_moving > 0) return { tone: 'text-info', text: `Moving artwork · ${library.stats.artwork_moving.toLocaleString('en-US')} left` }
    if (library.stats.images_generating > 0) return { tone: 'text-info', text: `Generating pictures · ${library.stats.images_generating.toLocaleString('en-US')} left` }
    if (library.stats.genres_reading > 0) return { tone: 'text-info', text: `Reading genres · ${library.stats.genres_reading.toLocaleString('en-US')} left` }
    if (library.stats.metadata_refreshing > 0) return { tone: 'text-info', text: `Refreshing info · ${library.stats.metadata_refreshing.toLocaleString('en-US')} left` }
    if ((library.stats.linked_fetching ?? 0) > 0) return { tone: 'text-info', text: `Getting posters from ${library.stats.linked_from} · ${library.stats.linked_fetching.toLocaleString('en-US')} left` }
    if (library.stats.item_count === 0) return { tone: 'text-muted-foreground', text: 'No media found in its folders yet.' }
    if (library.stats.metadata_pending > 0)
      return {
        tone: 'text-warning',
        text:
          library.kind === 'movies'
            ? `${plural(library.stats.metadata_pending, 'movie')} waiting for posters`
            : `Matching ${plural(library.stats.metadata_pending, 'item')}`,
      }
    return { tone: 'text-success', text: `Up to date · scanned ${timeAgo(library.last_scan_at)}` }
  })()

  return (
    <div className="flex flex-col gap-2">
      {/* React hoists and dedupes this stylesheet; the indeterminate bar below needs it. */}
      <style href="library-status-slide" precedence="default">
        {'@keyframes slide { from { transform: translateX(-100%) } to { transform: translateX(300%) } }'}
      </style>
      <p className={cn('text-sm', status.tone)} role="status">
        {status.text}
        {busy && eta && <span className="text-muted-foreground"> · {eta}</span>}
      </p>
      {/* Its titles wait behind other work on the server: say so (admins). */}
      {(library.stats.metadata_pending > 0 || library.scanning) && <StartsAfter server={library.server} jobs={['matching', 'details', `scan:${library.id}`]} />}
      {busy && (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-surface-raised"
          role="progressbar"
          aria-label={status.text}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent !== null ? Math.round(percent) : undefined}
        >
          {percent !== null ? (
            <div className="h-full rounded-full bg-info transition-[width] duration-200" style={{ width: `${percent}%` }} />
          ) : (
            <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-info" />
          )}
        </div>
      )}
    </div>
  )
}
