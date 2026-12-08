import { Check, ChevronDown, X } from 'lucide-react-native'
import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, TVFocusGuideView, useWindowDimensions, View, type ViewStyle } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Focusable } from './Focusable'

/** A bare page (connect, sign-in, profiles): no sidebar, as the web's 'bare' layout. */
export function Screen({ children, scroll = true, style }: { children: ReactNode; scroll?: boolean; style?: ViewStyle }) {
  const content = <View style={[styles.content, style]}>{children}</View>
  return <View style={styles.screen}>{scroll ? <ScrollView contentContainerStyle={{ flexGrow: 1 }}>{content}</ScrollView> : content}</View>
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title} accessibilityRole="header">{children}</Text>
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: object }) {
  return <Text style={[styles.body, muted && { color: colors.muted }, style]}>{children}</Text>
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={[styles.body, { color: colors.danger }]} accessibilityRole="alert">{children}</Text> : null
}

export function Loading() {
  return (
    <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' }]}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  )
}

/**
 * The web's Button: secondary (raised), primary (accent, also a pressed toggle) or `ghost` (no fill);
 * `sm` 36 px tall, default 40, `large` 48 (`height` overrides it, as the library toolbar's h-11); 8 px
 * corners. Icon-only it's square unless `width` says otherwise (a large "⋯" is h-12 px-5). `selected`
 * is a toggle's state that doesn't fill it (Favorite, Later).
 */
export function Button({ label, onPress, onLongPress, primary, ghost, large, small, height, width, pressed, selected, disabled, autoFocus, icon, accessibilityLabel, onFocus }: { label?: string; onPress: () => void; onLongPress?: () => void; primary?: boolean; ghost?: boolean; large?: boolean; small?: boolean; height?: number; width?: number; pressed?: boolean; selected?: boolean; disabled?: boolean; autoFocus?: boolean; icon?: ReactNode; accessibilityLabel?: string; onFocus?: () => void }) {
  const theme = useTheme()
  const filled = primary || pressed
  const padding = !label ? 0 : small ? (icon ? space[3] : space[4]) : large ? (icon ? space[5] : px(28)) : icon ? space[4] : space[5]
  const state = pressed ?? selected
  return (
    <Focusable
      onPress={disabled ? undefined : onPress}
      onLongPress={onLongPress}
      onFocus={onFocus}
      disabled={disabled}
      hasTVPreferredFocus={autoFocus}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={state === undefined ? undefined : { selected: state }}
      radius={radius.md}
      style={[
        styles.button,
        { height: height ?? (small ? px(36) : large ? px(48) : px(40)), paddingHorizontal: padding, gap: small ? space[1.5] : space[2], backgroundColor: filled ? theme.accent : ghost ? undefined : theme.surfaceRaised },
        !label && { width: width ?? height ?? (small ? px(36) : large ? px(48) : px(40)) },
        disabled && { opacity: 0.5 },
      ]}
    >
      {icon}
      {label ? <Text style={[large && !height ? type.body : type.bodySm, { fontWeight: '500', color: filled ? theme.accentForeground : colors.foreground }]}>{label}</Text> : null}
    </Focusable>
  )
}

/** A muted text link or toggle (the web's `text-sm text-muted-foreground hover:text-foreground`). */
export function TextButton({ label, onPress, accessibilityLabel, expanded }: { label: string; onPress: () => void; accessibilityLabel?: string; expanded?: boolean }) {
  return (
    <Focusable accessibilityRole={expanded === undefined ? 'link' : 'button'} accessibilityLabel={accessibilityLabel ?? label} accessibilityState={expanded === undefined ? undefined : { expanded }} onPress={onPress}>
      {({ focused }) => <Text style={[type.bodySm, { color: focused ? colors.foreground : colors.muted }]}>{label}</Text>}
    </Focusable>
  )
}

/**
 * The web's ui/dialog: a box (32rem, p-8 here as Home settings asks) over a black/80 scrim, with its
 * Close button; focus stays inside, Menu closes it.
 */
export function Dialog({ open, onClose, title, description, width = px(512), children }: { open: boolean; onClose: () => void; title: string; description?: string; width?: number; children: ReactNode }) {
  const theme = useTheme()
  const { height } = useWindowDimensions()
  const [close, setClose] = useState<View | null>(null)
  return (
    <Modal transparent visible={open} animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.8)' }}>
        <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={{ width, maxHeight: height * 0.85, borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.background }}>
          <ScrollView contentContainerStyle={{ padding: space[8], gap: space[4] }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[4] }}>
              {/* Up from anywhere below lands on Close (the web's top-right X), however far right it is. */}
              <TVFocusGuideView destinations={close ? [close] : []} style={{ flex: 1, gap: space[2] }}>
                <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
                  {title}
                </Text>
                {description ? <Text style={[type.bodySm, { color: colors.muted }]}>{description}</Text> : null}
              </TVFocusGuideView>
              <View ref={setClose} collapsable={false} style={{ marginTop: -space[4], marginRight: -space[4] }}>
                <Focusable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} radius={radius.sm} style={{ padding: space[1], opacity: 0.7 }}>
                  <X size={px(16)} color={colors.foreground} />
                </Focusable>
              </View>
            </View>
            {children}
          </ScrollView>
        </TVFocusGuideView>
      </View>
    </Modal>
  )
}

/**
 * The web's ui/select: a bordered trigger with the chosen label and a chevron; selecting it opens the
 * options (the chosen one focused, with its check), as the remote's popover.
 */
export function Select<T extends string>({ value, options, onChange, label, minWidth, height = px(44) }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string; minWidth: number; height?: number }) {
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const chosen = options.find((o) => o.value === value)
  return (
    <>
      <Focusable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen?.label ?? ''}`}
        onPress={() => setOpen(true)}
        radius={radius.md}
        style={{ minWidth, height, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: withAlpha(theme.border, 0.3) }}
      >
        <Text numberOfLines={1} style={[type.bodySm, { color: colors.foreground }]}>
          {chosen?.label}
        </Text>
        <ChevronDown size={px(16)} color={colors.muted} style={{ opacity: 0.5 }} />
      </Focusable>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={{ minWidth: Math.max(minWidth, px(128)), maxHeight: '80%', borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat, boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)' }}>
            <ScrollView contentContainerStyle={{ padding: space[1] }} accessibilityLabel={label}>
              {options.map((o) => (
                <Focusable
                  key={o.value}
                  ring={false}
                  hasTVPreferredFocus={o.value === value}
                  accessibilityRole="button"
                  accessibilityLabel={o.label}
                  accessibilityState={{ selected: o.value === value }}
                  onPress={() => {
                    setOpen(false)
                    if (o.value !== value) onChange(o.value)
                  }}
                >
                  {({ focused }) => (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingLeft: space[2], paddingRight: space[8], paddingVertical: space[1.5], borderRadius: radius.sm, backgroundColor: focused ? colors.foreground15 : undefined }}>
                      <Text style={[type.bodySm, { color: colors.foreground }]}>{o.label}</Text>
                      {o.value === value && <Check size={px(16)} color={colors.muted} style={{ position: 'absolute', right: space[2] }} />}
                    </View>
                  )}
                </Focusable>
              ))}
            </ScrollView>
          </TVFocusGuideView>
        </View>
      </Modal>
    </>
  )
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space[2] }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        // tvOS draws its own field (a pill that lights up when focused): a box of ours would frame it twice.
        style={Platform.isTV ? styles.tvInput : styles.input}
      />
    </View>
  )
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, padding: px(56), gap: space[6] },
  title: { ...type.headline, color: colors.foreground },
  body: { ...type.body, color: colors.foreground },
  label: { ...type.bodySm, color: colors.muted, fontWeight: '500' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', borderRadius: radius.md },
  tvInput: { ...type.body, color: colors.foreground, minWidth: px(320) },
  input: { ...type.bodySm, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space[3], height: px(44), minWidth: px(320) },
})
