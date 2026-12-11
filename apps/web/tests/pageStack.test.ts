import { describe, expect, it } from 'vitest'
import { MOST, stepTo, type Layer } from '../src/lib/pageStack'

const at = (key: string, page: string): Layer<string> => ({ key, page, data: page })
const pages = (stack: Layer<string>[]) => stack.map((l) => l.page)

describe('stepTo', () => {
  const music = [at('a', '/music')]

  it('slides a page opened from another in on top of it', () => {
    const { stack, step } = stepTo(music, at('b', '/artist'), 'PUSH', '/artist')
    expect(pages(stack)).toEqual(['/music', '/artist'])
    expect(step).toBe('push')
  })

  it('goes back to the page underneath, kept as it was, at its own entry', () => {
    const two = stepTo(music, at('b', '/artist'), 'PUSH', '/artist').stack
    const { stack, step } = stepTo(two, at('a', '/music'), 'POP', '/music')
    expect(pages(stack)).toEqual(['/music'])
    expect(step).toBe('back')
  })

  it('keeps the same page when only its address changes (its query)', () => {
    const { stack, step } = stepTo(music, at('c', '/music'), 'REPLACE', '/music')
    expect(stack).toEqual([at('c', '/music')])
    expect(step).toBeNull()
  })

  it('starts again on a tab page, on a replaced page, and on a step back further than one page', () => {
    const two = stepTo(music, at('b', '/artist'), 'PUSH', '/artist').stack
    expect(stepTo(two, at('d', '/search'), 'PUSH', '/search')).toEqual({ stack: [at('d', '/search')], step: null })
    expect(stepTo(two, at('d', '/login'), 'REPLACE', '/login').stack).toEqual([at('d', '/login')])
    expect(stepTo(two, at('z', '/old'), 'POP', '/old').stack).toEqual([at('z', '/old')])
  })

  it(`keeps at most ${MOST} pages`, () => {
    let stack = music
    for (const k of ['b', 'c', 'd', 'e', 'f']) stack = stepTo(stack, at(k, `/${k}`), 'PUSH', `/${k}`).stack
    expect(pages(stack)).toEqual(['/c', '/d', '/e', '/f'])
  })
})
