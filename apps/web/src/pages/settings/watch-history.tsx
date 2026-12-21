import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout from '@/components/SettingsLayout'
import { PlexImport } from '@/components/settings/PlexImport'
import { LetterboxdFiles, WatchHistory } from '@/components/settings/WatchHistory'
import { useTitle } from '@/lib/head'

/** Each server's links are its own: choosing another server reloads the page. */
export const keyByFullPath = true

export default function WatchHistoryPage() {
  useTitle('Watch history · Lithium')
  return (
    <SettingsLayout title="Watch history" description="Keep Trakt, Simkl and Letterboxd in step with what you watch here, and bring what you watched on Plex." cards>
      <CardGrid>
        <WatchHistory />
        <LetterboxdFiles />
        <PlexImport />
      </CardGrid>
    </SettingsLayout>
  )
}
