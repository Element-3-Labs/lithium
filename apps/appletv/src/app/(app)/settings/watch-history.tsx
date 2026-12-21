import { PlexImport } from '@/components/settings/PlexImport'
import { WatchHistory } from '@/components/settings/WatchHistory'
import { CardGrid, perServer, SettingsLayout } from '@/components/settings/Settings'

/** web pages/settings/watch-history.tsx, of the server chosen in "Settings for". */
function Screen() {
  return (
    <SettingsLayout title="Watch history" description="Keep Trakt, Simkl and Letterboxd in step with what you watch here, and bring what you watched on Plex." cards>
      <CardGrid>
        <WatchHistory />
        <PlexImport />
      </CardGrid>
    </SettingsLayout>
  )
}

export default perServer(Screen)
