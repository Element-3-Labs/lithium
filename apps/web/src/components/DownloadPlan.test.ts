import { describe, expect, it } from 'vitest'
import { sharedFolder } from './DownloadPlan'

describe('sharedFolder', () => {
  it('is the folder all files share', () => {
    expect(sharedFolder(['Dune (2021)/Dune (2021).mkv'])).toBe('Dune (2021)')
    expect(sharedFolder(['Show/Season 01/E01.mkv', 'Show/Season 01/E02.mkv'])).toBe('Show/Season 01')
    expect(sharedFolder(['Show/Season 01/E01.mkv', 'Show/Season 02/E01.mkv'])).toBe('Show')
    expect(sharedFolder(['a.mkv'])).toBe('')
    expect(sharedFolder([])).toBe('')
  })
})
