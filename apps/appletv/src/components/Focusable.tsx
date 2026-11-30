import { type ReactNode } from 'react'
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native'
import { colors, radius } from '@/theme'

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>
  /** Grows a little when focused (posters). */
  grow?: boolean
  children: ReactNode | ((state: { focused: boolean }) => ReactNode)
}

/** Anything selectable: reachable with a D-pad or keyboard, with a clear amber focus ring. */
export function Focusable({ style, grow, children, ...props }: Props) {
  return (
    <Pressable
      focusable
      {...props}
      style={(state) => {
        const focused = 'focused' in state && Boolean(state.focused)
        return [
          { borderRadius: radius.md, borderWidth: 3, borderColor: 'transparent' },
          style,
          focused && { borderColor: colors.accent, transform: grow ? [{ scale: 1.05 }] : undefined },
          state.pressed && { opacity: 0.85 },
        ]
      }}
    >
      {(state) => (typeof children === 'function' ? children({ focused: 'focused' in state && Boolean(state.focused) }) : children)}
    </Pressable>
  )
}
