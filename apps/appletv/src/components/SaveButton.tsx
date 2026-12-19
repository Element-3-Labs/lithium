import { Check } from 'lucide-react-native'
import { type ComponentProps, useEffect } from 'react'
import { AccessibilityInfo, ActivityIndicator } from 'react-native'
import { useTheme } from '@/lib/artwork'
import type { SaveState } from '@/lib/useSaving'
import { colors, px } from '@/theme'
import { Button } from './ui'

const LABEL = { saving: 'Saving…', saved: 'Saved' } as const

/**
 * web components/SaveButton.tsx: "Saving…" then "Saved" (see `useSaving`). It stays focusable
 * while it saves, ignoring presses, so the remote's focus doesn't jump away.
 */
export function SaveButton({ state, label = 'Save', disabled, onPress, primary, ...props }: ComponentProps<typeof Button> & { state: SaveState }) {
  useEffect(() => {
    if (state !== 'idle') AccessibilityInfo.announceForAccessibility(LABEL[state])
  }, [state])
  const theme = useTheme()
  const tint = primary ? theme.accentForeground : colors.foreground
  return (
    <Button
      {...props}
      primary={primary}
      label={state === 'idle' ? label : LABEL[state]}
      icon={state === 'saving' ? <ActivityIndicator size="small" color={tint} /> : state === 'saved' ? <Check size={px(16)} color={tint} /> : undefined}
      disabled={disabled && state === 'idle'}
      onPress={state === 'saving' ? () => {} : onPress}
    />
  )
}
