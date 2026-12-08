import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native'
import { colors, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'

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
    <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  )
}

export function Button({ label, onPress, primary, disabled, autoFocus }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <Focusable onPress={disabled ? undefined : onPress} disabled={disabled} hasTVPreferredFocus={autoFocus} accessibilityRole="button" accessibilityLabel={label} style={[styles.button, primary ? { backgroundColor: colors.accent } : { backgroundColor: colors.surfaceRaised }, disabled && { opacity: 0.5 }]}>
      <Text style={[styles.buttonLabel, primary && { color: colors.accentForeground }]}>{label}</Text>
    </Focusable>
  )
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false)
  return (
    <View style={{ gap: space.sm }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        onFocus={(e) => {
          setFocused(true)
          props.onFocus?.(e)
        }}
        onBlur={(e) => {
          setFocused(false)
          props.onBlur?.(e)
        }}
        // tvOS draws its own field (a pill that lights up when focused): a box of ours would frame it twice.
        style={Platform.isTV ? styles.tvInput : [styles.input, focused && { borderColor: colors.accent }]}
      />
    </View>
  )
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, padding: space.gutter, gap: space.lg },
  title: { color: colors.foreground, fontSize: type.display, fontWeight: '700' },
  heading: { color: colors.foreground, fontSize: type.heading, fontWeight: '600' },
  body: { color: colors.foreground, fontSize: type.body, lineHeight: type.body * 1.45 },
  label: { color: colors.muted, fontSize: type.caption, fontWeight: '600' },
  button: { paddingHorizontal: space.lg, paddingVertical: space.md, alignSelf: 'flex-start', borderRadius: radius.md },
  buttonLabel: { color: colors.foreground, fontSize: type.body, fontWeight: '600' },
  tvInput: { color: colors.foreground, fontSize: type.body, minWidth: 320 },
  input: { color: colors.foreground, fontSize: type.body, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.surfaceRaised, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.md, minWidth: 320 },
})
