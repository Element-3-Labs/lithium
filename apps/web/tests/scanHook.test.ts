import { describe, expect, it } from 'vitest'
import { hookUrl } from '@/components/ScanHook'

describe('hookUrl', () => {
  it('builds the webhook URL on the server address, with the token encoded', () => {
    expect(hookUrl('http://192.168.1.10:8730/', 'lsh_a+b')).toBe('http://192.168.1.10:8730/api/v1/hooks/scan?token=lsh_a%2Bb')
    expect(hookUrl('https://lithium.example', 'lsh_x')).toBe('https://lithium.example/api/v1/hooks/scan?token=lsh_x')
  })
})
