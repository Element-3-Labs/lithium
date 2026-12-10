import { expect, it } from 'vitest'
import { qrPath } from './qr'

it('draws a QR code as squares within its size', () => {
  const { path, size } = qrPath('https://lithium.stream/')
  expect(size).toBeGreaterThan(21)
  expect(path).toMatch(/^M\d+ \d+h1v1h-1z/)
  const xs = [...path.matchAll(/M(\d+) (\d+)/g)].flatMap((m) => [Number(m[1]), Number(m[2])])
  expect(Math.max(...xs)).toBeLessThan(size - 2)
  expect(Math.min(...xs)).toBeGreaterThanOrEqual(2)
})
