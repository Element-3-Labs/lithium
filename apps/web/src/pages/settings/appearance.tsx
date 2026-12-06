import { PanelLeft, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout from '@/components/SettingsLayout'
import { ArtworkColorsSwitch, FloatingSwitch, NavSoundSwitch } from '@/components/settings/DeviceControls'
import SettingsSection from '@/components/settings/SettingsSection'
import SidebarSettings from '@/components/settings/SidebarSettings'
import { artworkColors } from '@/lib/artworkColors'
import { floatingUi } from '@/lib/floatingUi'
import { useTitle } from '@/lib/head'
import { navSound } from '@/lib/navSound'
import { isTv } from '@/lib/tv'

/** One switch of the card: its name, what it does, and the switch (labelled by the name's id). */
function Row({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-6">
      <span>
        <span id={id} className="block font-medium">
          {title}
        </span>
        <span className="mt-1 block text-sm text-muted-foreground">{hint}</span>
      </span>
      {children}
    </label>
  )
}

export default function Page() {
  useTitle('Appearance · Lithium')
  const tv = isTv()
  const floating = floatingUi.use()
  const colors = artworkColors.use()
  const sound = navSound.use()
  const on = [!tv && floating && 'Floating', !tv && colors && 'artwork colors', sound && 'sound'].filter(Boolean).join(' · ')
  return (
    <SettingsLayout title="Appearance" description="How Lithium looks and sounds as you move around, and what your sidebar shows." cards>
      <CardGrid>
        <SettingsSection icon={Sparkles} title="Look and feel" scope="device" status={on ? on.charAt(0).toUpperCase() + on.slice(1) : 'All off'}>
          {!tv && (
            <Row id="floating-heading" title="Floating UI" hint="The sidebar and the player float, with space around them and rounded corners.">
              <FloatingSwitch />
            </Row>
          )}
          {!tv && (
            <Row id="artwork-colors-heading" title="Colors from the artwork" hint="Pages and the player take on the colors of the poster or cover they show. Turn off to keep Lithium’s own colors everywhere.">
              <ArtworkColorsSwitch />
            </Row>
          )}
          <Row id="nav-sound-heading" title="Navigation sound" hint="A soft tick as you move with the arrow keys or a remote.">
            <NavSoundSwitch />
          </Row>
        </SettingsSection>
        <SettingsSection icon={PanelLeft} title="Sidebar" scope="everywhere" status="What it shows, and in which order" description="It follows you on every device; each profile has its own.">
          <SidebarSettings />
        </SettingsSection>
      </CardGrid>
    </SettingsLayout>
  )
}
