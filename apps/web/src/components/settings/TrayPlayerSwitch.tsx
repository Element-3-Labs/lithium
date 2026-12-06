import { useEffect } from 'react'
import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'
import { loadTrayPlayer, setTrayPlayer, trayPlayer } from '@/lib/desktopTray'

/** The desktop app's tray player: its icon, and Lithium running on once the window closes. */
export function TrayPlayerSwitch({ labelledBy }: { labelledBy: string }) {
  const on = trayPlayer.use()
  useEffect(() => {
    if (on === null) void loadTrayPlayer().catch(() => {})
  }, [on])
  return (
    <Switch
      checked={on ?? true}
      disabled={on === null}
      onCheckedChange={(next) => void setTrayPlayer(next).catch((e: unknown) => toast.error(`Couldn’t change the tray player: ${String(e)}`))}
      aria-labelledby={labelledBy}
    />
  )
}
