import { encode } from 'uqr'

/** A QR code, dark on white whatever the theme (phones read it so). */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { border: 2 })
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="size-64 rounded-lg bg-white" shapeRendering="crispEdges">
      <path d={path} fill="black" />
    </svg>
  )
}
