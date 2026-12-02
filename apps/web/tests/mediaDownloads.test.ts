import { describe, expect, it } from 'vitest'
import { downloadLabel } from '../src/lib/mediaDownloads'

describe('downloads', () => {
  it('says the size, and how many files a collection holds', () => {
    expect(downloadLabel(null)).toBe('Download')
    expect(downloadLabel({ size: 4.2 * 1024 ** 3, files: 1 })).toBe('Download · 4.2 GB')
    expect(downloadLabel({ size: 8.1 * 1024 ** 3, files: 12 })).toBe('Download all · 12 files, 8.1 GB')
  })
})
