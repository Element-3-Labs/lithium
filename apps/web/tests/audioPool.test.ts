import { expect, it, vi } from 'vitest'

it('unlocks its elements on the first click, lends them, and takes them back emptied', async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:silence')
  const { giveAudio, takeAudio } = await import('../src/lib/audioPool')

  dispatchEvent(new Event('pointerdown'))
  expect(play).toHaveBeenCalledTimes(5)
  // A second click unlocks nothing new.
  dispatchEvent(new Event('pointerdown'))
  expect(play).toHaveBeenCalledTimes(5)

  const element = takeAudio()
  element.src = 'http://server/song.flac'
  giveAudio(element)
  expect(element.getAttribute('src')).toBeNull()
  expect(takeAudio()).toBe(element)
  giveAudio(element)
})

it('on iPhone, unlocks nothing while a song plays (the lock screen would show its silence)', async () => {
  vi.resetModules()
  vi.doMock('../src/lib/capabilities', () => ({ appleMobile: true }))
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  play.mockClear()
  await import('../src/lib/audioPool')
  const song = document.createElement('audio')
  Object.defineProperty(song, 'paused', { value: false })
  document.body.append(song)
  dispatchEvent(new Event('touchend'))
  expect(play).not.toHaveBeenCalled()
  song.remove()
  dispatchEvent(new Event('touchend'))
  expect(play).toHaveBeenCalled()
})

it('on iPhone, a song kept ready waits muted and untouched, so the lock screen shows the one playing', async () => {
  vi.resetModules()
  vi.doMock('../src/lib/capabilities', () => ({ appleMobile: true }))
  const { hold, release } = await import('../src/lib/onePlaying')
  const { giveAudio, takeAudio } = await import('../src/lib/audioPool')
  const element = takeAudio()
  hold(element)
  expect(element.muted).toBe(true)
  release(element)
  expect(element.muted).toBe(false)
  giveAudio(element)
  // Stopped already: not even a `pause()`, which WebKit tells the lock screen.
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause')
  expect(takeAudio()).toBe(element)
  expect(pause).not.toHaveBeenCalled()
})
