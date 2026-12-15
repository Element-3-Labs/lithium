import { WatchHistory } from '@/components/settings/WatchHistory'
import { CardGrid, perServer, SettingsLayout } from '@/components/settings/Settings'

/** web pages/settings/watch-history.tsx, of the server chosen in "Settings for". */
function Screen() {
  return (
    <SettingsLayout title="Watch history" description="Keep Trakt, Simkl and Letterboxd in step with what you watch here." cards>
      <CardGrid>
        <WatchHistory />
      </CardGrid>
    </SettingsLayout>
  )
}

export default perServer(Screen)
