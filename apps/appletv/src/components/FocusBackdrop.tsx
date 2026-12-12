import { effects, motion } from '@lithium/tokens'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated'
import { useFeatured, useTheme } from '@/lib/artwork'
import { ServerScope } from '@/lib/session'
import { AuthImage } from './AuthImage'

/**
 * Behind every page (web components/FocusBackdrop.tsx): the featured artwork top right, 70% × 70vh at 30%,
 * faded into the ground to the right from 30% and upward from 35%, cross-fading over 250 ms (the old image
 * stays until the new one has loaded). Without artwork, the website's amber glow and grain, still (as on TVs).
 */
export function FocusBackdrop() {
  const { width, height } = useWindowDimensions()
  const { background } = useTheme()
  const featured = useFeatured()
  const image = featured?.image ?? null
  const clear = `${background}00`
  const still = useReducedMotion()
  // The image is fetched at half its drawn width (`width` 35%, drawn over 70%): at 30% under two
  // gradients it looks the same, and a TV decodes a quarter of the pixels on every featured title.
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ServerScope server={featured?.server}>
        <AuthImage path={image} width={width * 0.35} transition={still ? 0 : motion.backdrop} style={{ position: 'absolute', top: 0, right: 0, width: '70%', height: height * 0.7, opacity: effects.backdropOpacity }} />
      </ServerScope>
      <LinearGradient colors={[background, clear]} locations={[0.3, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={[background, clear]} locations={[0.35, 1]} start={{ x: 0, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />
      {!image && (
        <Animated.View entering={FadeIn.duration(motion.backdrop)} style={StyleSheet.absoluteFill}>
          {/* Drawn by scripts/assets.mjs from styles.css: the glow over the whole screen, the grain in its box (top −25vh, right −10%, 80vh × 70%). */}
          <Image source={require('../../assets/images/glow.png')} style={[StyleSheet.absoluteFill, { opacity: effects.glowOpacity }]} contentFit="fill" />
          <Image
            source={require('../../assets/images/grain.png')}
            style={{ position: 'absolute', top: -height * 0.25, right: -width * 0.1, width: width * 0.7, height: height * 0.8, opacity: effects.grainOpacity }}
            contentFit="fill"
          />
        </Animated.View>
      )}
    </View>
  )
}
