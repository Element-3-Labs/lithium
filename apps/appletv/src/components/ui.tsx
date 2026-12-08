import { type ReactNode } from 'react'
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type } from '@/theme'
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

/** The web's Button: secondary (raised) or primary (accent), 40 px tall (48 with `large`), 8 px corners. */
export function Button({ label, onPress, primary, large, disabled, autoFocus, icon }: { label: string; onPress: () => void; primary?: boolean; large?: boolean; disabled?: boolean; autoFocus?: boolean; icon?: ReactNode }) {
  const theme = useTheme()
  return (
    <Focusable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      hasTVPreferredFocus={autoFocus}
      accessibilityRole="button"
      accessibilityLabel={label}
      radius={radius.md}
      style={[styles.button, large && { height: px(48), paddingHorizontal: icon ? space[5] : px(28) }, { backgroundColor: primary ? theme.accent : theme.surfaceRaised }, disabled && { opacity: 0.5 }]}
    >
      {icon}
      <Text style={[large ? type.body : type.bodySm, { fontWeight: '500', color: primary ? theme.accentForeground : colors.foreground }]}>{label}</Text>
    </Focusable>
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
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], height: px(40), paddingHorizontal: space[5], alignSelf: 'flex-start', borderRadius: radius.md },
  tvInput: { ...type.body, color: colors.foreground, minWidth: px(320) },
  input: { ...type.bodySm, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space[3], height: px(44), minWidth: px(320) },
})
