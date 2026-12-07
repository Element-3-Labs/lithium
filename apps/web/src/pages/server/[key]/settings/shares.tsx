import NetworkShares from '@/components/NetworkShares'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { useTitle } from '@/lib/head'

/** The server's network shares (SMB): library folders can live on them. */
export default function Page() {
  useTitle('Network shares · Lithium')
  return (
    <ServerSettingsLayout
      title="Network shares"
      description="Folders on a NAS or another computer (SMB). Lithium signs in to them itself, so libraries on them work without mounting anything on this machine."
    >
      <NetworkShares />
    </ServerSettingsLayout>
  )
}
