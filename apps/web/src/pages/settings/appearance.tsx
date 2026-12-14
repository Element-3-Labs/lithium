import { PanelLeft, Sparkles, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout from '@/components/SettingsLayout'
import { ArtworkColorsSwitch, FloatingSwitch, HapticsSwitch, NavSoundSwitch, ScoreIconsSwitch } from '@/components/settings/DeviceControls'
import SettingsSection from '@/components/settings/SettingsSection'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { artworkColors } from '@/lib/artworkColors'
import { floatingUi } from '@/lib/floatingUi'
import { hapticFeedback, hasHaptics } from '@/lib/haptics'
import { useTitle } from '@/lib/head'
import { navSound } from '@/lib/navSound'
import { openSidebarSettings } from '@/lib/sidebar'
import { RATING_SOURCES, type RatingSource, ratingSource, scoreIcons, setRatingSource } from '@/lib/ratingPrefs'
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
  const haptics = hapticFeedback.use() && hasHaptics()
  const icons = scoreIcons.use()
  const source = ratingSource.use()
  const sourceLabel = RATING_SOURCES.find((s) => s.value === source)?.label ?? 'Best score'
  const on = [floating && 'Floating', !tv && colors && 'artwork colors', sound && 'sound', haptics && 'haptics'].filter(Boolean).join(' · ')
  return (
    <SettingsLayout title="Appearance" description="How Lithium looks and sounds as you move around, and what your sidebar shows." cards>
      <CardGrid>
        <SettingsSection icon={Sparkles} title="Look and feel" scope="device" status={on ? on.charAt(0).toUpperCase() + on.slice(1) : 'All off'}>
          <Row id="floating-heading" title="Floating UI" hint="The sidebar and the player float, with space around them and rounded corners.">
            <FloatingSwitch />
          </Row>
          {!tv && (
            <Row id="artwork-colors-heading" title="Colors from the artwork" hint="Pages and the player take on the colors of the poster or cover they show. Turn off to keep Lithium’s own colors everywhere.">
              <ArtworkColorsSwitch />
            </Row>
          )}
          <Row id="nav-sound-heading" title="Navigation sound" hint="A soft tick as you move with the arrow keys or a remote.">
            <NavSoundSwitch />
          </Row>
          {hasHaptics() && (
            <Row id="haptics-heading" title="Haptic feedback" hint="A light tap in your hand when you press a button, a tile or a link.">
              <HapticsSwitch />
            </Row>
          )}
        </SettingsSection>
        <SettingsSection icon={Star} title="Ratings" scope="everywhere" status={`${icons ? 'Icons' : 'Names'} · sorted by ${sourceLabel}`}>
          <Row id="score-icons-heading" title="Rating icons" hint="Show IMDb, Rotten Tomatoes, Metacritic and TMDB as small icons instead of their names.">
            <ScoreIconsSwitch />
          </Row>
          <div className="flex items-start justify-between gap-6">
            <span>
              <span id="rating-source-heading" className="block font-medium">
                Sort by rating uses
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">The score a library’s “Rating” sort orders titles by. Best score takes each title’s highest, whatever its source.</span>
            </span>
            <Select value={source} onValueChange={(value) => setRatingSource(value as RatingSource)}>
              <SelectTrigger className="data-[size=default]:h-11 min-w-44" aria-labelledby="rating-source-heading">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RATING_SOURCES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </SettingsSection>
        <SettingsSection icon={PanelLeft} title="Sidebar" scope="everywhere" status="What it shows, and in which order" onOpen={openSidebarSettings} />
      </CardGrid>
    </SettingsLayout>
  )
}
