import { type ReactNode, type Ref, useContext, useRef, useState } from 'react'
import { Pressable, type PressableProps, type StyleProp, View, type ViewInstance, type ViewStyle } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { tick } from '@/lib/navSound'
import { blurred, focusedIn, SidebarPartContext } from '@/lib/sidebarFocus'
import { layout, radius as radii } from '@/theme'

type Props = Omit<PressableProps, 'style' | 'children'> & {
  ref?: Ref<ViewInstance>
  style?: StyleProp<ViewStyle>
  /** The corner radius the ring follows (the web's focus rule rounds to --radius-sm). */
  radius?: number
  /** Off where the item draws its own focus (a menu row's fill, a tile's frame). */
  ring?: boolean
  children: ReactNode | ((state: { focused: boolean }) => ReactNode)
}

/** Anything selectable with the remote: the web's focus ring (3 px, 3 px out, in the accent) and the navigation tick. */
export function Focusable({ style, radius = radii.sm, ring = true, children, onFocus, onBlur, ...props }: Props) {
  const [focused, setFocused] = useState(false)
  // In the sidebar: which part has the focus, for holding Down there.
  const part = useContext(SidebarPartContext)
  const self = useRef({})
  return (
    <Pressable
      focusable
      {...props}
      onFocus={(e) => {
        setFocused(true)
        tick()
        if (part) focusedIn(part, self.current)
        onFocus?.(e)
      }}
      onBlur={(e) => {
        setFocused(false)
        if (part) blurred(self.current)
        onBlur?.(e)
      }}
      // Focused, it comes forward: its ring would otherwise go under the next sibling's background.
      style={[{ borderRadius: radius }, style, focused && { zIndex: 1 }]}
    >
      {typeof children === 'function' ? children({ focused }) : children}
      {ring && focused && <Ring radius={radius} />}
    </Pressable>
  )
}

/** The focus ring around its parent: `outline: 3px solid var(--ring); outline-offset: 3px`. */
export function Ring({ radius }: { radius: number }) {
  const { accent } = useTheme()
  const out = layout.ring + layout.ringOffset
  return <View pointerEvents="none" style={{ position: 'absolute', top: -out, left: -out, right: -out, bottom: -out, borderWidth: layout.ring, borderColor: accent, borderRadius: radius + out }} />
}
