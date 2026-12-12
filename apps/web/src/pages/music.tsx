import HubLibraries, { useHubLibraries } from '@/components/hub/HubLibraries'
import PlaylistNav from '@/components/playlists/PlaylistNav'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'

/** The phone's Music tab: the music libraries, then the playlists. */
export default function Page() {
  useTitle('Music · Lithium')
  const { loaded } = useLibraries()
  const libraries = useHubLibraries(['music'])
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-tight">Music</h1>
      <HubLibraries libraries={libraries} />
      {!libraries.length && loaded && <p className="text-muted-foreground">No music library yet.</p>}
      <PlaylistNav />
    </div>
  )
}
