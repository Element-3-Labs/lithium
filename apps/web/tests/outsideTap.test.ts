import { expect, it, vi } from 'vitest'
import { swallowNextClick } from '../src/lib/outsideTap'

const outside = (pointerType: string) => new CustomEvent('pointerdownoutside', { detail: { originalEvent: { pointerType } } }) as CustomEvent<{ originalEvent: PointerEvent }>

it('swallows the click a touch closing a menu makes, once; a mouse click goes through', () => {
  const song = document.createElement('button')
  const play = vi.fn()
  song.addEventListener('click', play)
  document.body.append(song)
  swallowNextClick(outside('touch'))
  song.click()
  expect(play).not.toHaveBeenCalled()
  song.click()
  expect(play).toHaveBeenCalledOnce()
  swallowNextClick(outside('mouse'))
  song.click()
  expect(play).toHaveBeenCalledTimes(2)
})
