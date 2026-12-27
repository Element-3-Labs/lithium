import { useMemo } from 'react'
import { Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { qrPath } from '@/lib/qr'
import { colors, px, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'

/**
 * A link a TV can't open: its QR code (dark on white, as phones read it) to scan with a phone, and the
 * address to type, without its scheme. It takes the focus, though pressing does nothing: a tvOS page only
 * scrolls to what the remote can focus, so a code below the fold would otherwise stay out of sight.
 */
export function QrLink({ url, label, size = px(192) }: { url: string; label: string; size?: number }) {
  const qr = useMemo(() => qrPath(url), [url])
  const shown = url.replace(/^https?:\/\//, '').replace(/\/$/, '')
  return (
    <View style={{ alignItems: 'center', gap: space[3] }}>
      <Focusable radius={radius.lg} accessibilityLabel={`${label}: ${shown}`}>
        <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#fff' }}>
          <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
            <Path d={qr.path} fill="#000" />
          </Svg>
        </View>
      </Focusable>
      <Text style={[type.bodySm, { textAlign: 'center', color: colors.muted }]}>{label}</Text>
      <Text selectable style={[type.bodySm, { textAlign: 'center', color: colors.foreground }]}>
        {shown}
      </Text>
    </View>
  )
}
