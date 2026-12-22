import { Text, View } from 'react-native'
import { createStore } from '@/lib/store'
import { colors, px, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'
import { Dialog } from './ui'

/** The open Remote buttons dialog, mounted once in the shell. */
export const remoteButtonsOpen = createStore(false)

type Row = { keys: string; hold?: boolean; does: string }

/**
 * What the Siri Remote's buttons do here (web ShortcutsDialog, the keyboard shortcuts on a TV): a remote
 * has no keys for shortcuts, so this says what its buttons, holds and swipes do.
 */
const ROWS: { group: string; items: Row[] }[] = [
  {
    group: 'Everywhere',
    items: [
      { keys: 'Play/Pause', does: 'Play or pause what is playing' },
      { keys: 'Play/Pause', hold: true, does: 'Voice command: speak while holding' },
      { keys: 'Assistant button', does: 'Ask the assistant: press Speak, then hold the Siri button' },
      { keys: 'Back', does: 'Go back to the page above; on Home, back to its top' },
      { keys: 'Swipe or click the edges', does: 'Move to the next item in that direction' },
      { keys: 'Down', hold: true, does: 'Jump to the music bar; in the full-screen music player, close it; in the sidebar, go to the playlists, then your profile' },
      { keys: 'Right', hold: true, does: 'Open the queue, while music plays' },
      { keys: 'Left', hold: true, does: 'Go to the sidebar' },
    ],
  },
  {
    group: 'Titles and tiles',
    items: [
      { keys: 'Click', does: 'Open it' },
      { keys: 'Click', hold: true, does: 'Open its menu' },
      { keys: 'Click on Play', hold: true, does: 'The other ways to play: from the start, another copy, with other subtitles…' },
    ],
  },
  {
    group: 'Video player',
    items: [
      { keys: 'Play/Pause', does: 'Play or pause' },
      { keys: 'Click or swipe left', does: 'Back 10 seconds, with the controls hidden' },
      { keys: 'Click or swipe right', does: 'Forward 30 seconds, with the controls hidden' },
      { keys: 'Left or right', hold: true, does: 'Keep moving back or forward' },
      { keys: 'Down', does: 'Show the controls' },
      { keys: 'Swipe on the seek bar', does: 'Move it with your finger' },
      { keys: 'Back', does: 'Close a panel, then the controls, then the player' },
    ],
  },
]

export function RemoteButtonsDialog() {
  const open = remoteButtonsOpen.use()
  let first = true
  return (
    <Dialog open={open} onClose={() => remoteButtonsOpen.set(false)} title="Remote buttons" description="What the Siri Remote’s buttons do in Lithium." width={px(720)}>
      {ROWS.map(({ group, items }) => (
        <View key={group} style={{ gap: space[1] }}>
          <Text accessibilityRole="header" style={[type.bodySm, { fontWeight: '600', color: colors.muted, marginBottom: space[1] }]}>
            {group}
          </Text>
          {items.map((row) => {
            const label = `${row.hold ? 'Hold ' : ''}${row.keys}`
            const preferred = first
            first = false
            return (
              // Focusable so the remote scrolls through the list; it does nothing when clicked.
              <Focusable key={label + row.does} ring={false} hasTVPreferredFocus={preferred} accessibilityRole="text" accessibilityLabel={`${label}: ${row.does}`} radius={radius.sm}>
                {({ focused }) => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], paddingHorizontal: space[2], paddingVertical: space[1.5], borderRadius: radius.sm, backgroundColor: focused ? colors.foreground15 : undefined }}>
                    <Text style={[type.bodySm, { width: px(240), fontWeight: '500', color: colors.foreground }]}>{label}</Text>
                    <Text style={[type.bodySm, { flex: 1, color: colors.muted }]}>{row.does}</Text>
                  </View>
                )}
              </Focusable>
            )
          })}
        </View>
      ))}
    </Dialog>
  )
}
