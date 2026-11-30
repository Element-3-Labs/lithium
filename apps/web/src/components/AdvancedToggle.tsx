import { Switch } from '@/components/ui/switch'
import { useAdvanced } from '@/lib/session'

/** Shows or hides expert options everywhere (remembered on this device). */
export default function AdvancedToggle() {
  const [advanced, setAdvanced] = useAdvanced()
  return (
    <label className="flex flex-none cursor-pointer items-center gap-3 text-sm text-muted-foreground">
      Advanced settings
      <Switch checked={advanced} onCheckedChange={setAdvanced} />
    </label>
  )
}
