import { describe, expect, it } from 'vitest'
import { dataFolderHint, storagePartLabel } from '../src/serverAbout'

describe('dataFolderHint', () => {
  it('says the desktop app keeps it', () => {
    expect(dataFolderHint('desktop')).toMatch(/desktop app/)
  })
  it('sends people to the Lithium Server app’s settings', () => {
    expect(dataFolderHint('server-app')).toMatch(/^Set in the Lithium Server app/)
  })
  it('names the config file that sets it', () => {
    expect(dataFolderHint('file', '/etc/lithium.toml')).toMatch('/etc/lithium.toml')
  })
  it('points at the flag, the variable, or both by default', () => {
    expect(dataFolderHint('flag')).toMatch('--data-dir')
    expect(dataFolderHint('env')).toMatch('LITHIUM_DATA_DIR')
    expect(dataFolderHint('default')).toMatch(/--data-dir.*LITHIUM_DATA_DIR/)
  })
})

describe('storagePartLabel', () => {
  it('reads known folders and keeps others', () => {
    expect(storagePartLabel('images')).toBe('Artwork')
    expect(storagePartLabel('mystery')).toBe('mystery')
  })
})
