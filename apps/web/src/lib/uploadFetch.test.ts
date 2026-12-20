import { describe, expect, it } from 'vitest'
import { uploadingText } from './uploadFetch'

describe('uploadingText', () => {
  it('shows the percent once the size is known', () => {
    expect(uploadingText('backup.zip', null)).toBe('Uploading backup.zip…')
    expect(uploadingText('backup.zip', 0.4299)).toBe('Uploading backup.zip… 42 %')
    expect(uploadingText('backup.zip', 1)).toBe('Uploading backup.zip… 100 %')
  })
})
