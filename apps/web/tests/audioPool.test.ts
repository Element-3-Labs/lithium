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
})
