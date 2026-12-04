import { useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SettingsLayout from '@/components/SettingsLayout'
import { Switch } from '@/components/ui/switch'
import { SHORTCUTS, setVoiceShortcut, voiceShortcut } from '@/lib/desktopVoice'
import { useTitle } from '@/lib/head'

/** The desktop app's voice key: held from any app, which key. */
export default function Page() {
  useTitle('Voice · Lithium')
  const [shortcut, setShortcut] = useState(voiceShortcut)
  const on = shortcut !== 'off'
  const change = (next: string) => {
    setShortcut(next)
    setVoiceShortcut(next).catch((e: unknown) => toast.error(`That key can’t be used: ${String(e)}`))
  }
  return (
    <SettingsLayout title="Voice" description="Hold the voice key, say what you want (“Daft Punk”, “joue Muse”, “pause”), and let go. Music plays in the background; a page opens in Lithium.">
      <div className="flex flex-col gap-6">
        <label className="flex cursor-pointer items-start justify-between gap-6">
          <span>
            <span className="block font-medium">From any app</span>
            <span className="mt-1 block text-sm text-muted-foreground">The key works even when Lithium isn’t in front. Turn it off if another app uses it.</span>
          </span>
          <Switch checked={on} onCheckedChange={(next) => change(next ? 'Alt+Space' : 'off')} aria-label="Voice key from any app" />
        </label>
        {on && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Voice key</span>
            <Choice className="w-48" value={shortcut} onChange={change} options={SHORTCUTS.map((s) => ({ value: s.value, label: s.label }))} aria-label="Voice key" />
          </div>
        )}
      </div>
    </SettingsLayout>
  )
}
