import { describe, expect, it } from 'vitest'
import type { Found } from '../src/discover/cache'
import { providerTitles } from '../src/discover/search'

const title = (t: string): Found => ({ kind: 'movie', ref: t, providerId: t, title: t, subtitle: null, poster: null, rating: null })

describe('providerTitles', () => {
  it('takes turns between the kinds, and names no provider when all answer', async () => {
    const search = async (kind: string) => ({ items: kind === 'movie' ? [title('m1'), title('m2')] : [title('s1')], more: false })
    expect(await providerTitles(['movie', 'show'], 'q', null, search)).toEqual({ titles: [title('m1'), title('s1'), title('m2')], unanswered: [] })
  })
  it('a provider that fails is named, once, and the others still count', async () => {
    const search = async (kind: string) => {
      if (kind === 'music') throw new Error('MusicBrainz answered 503')
      return { items: [title('m1')], more: false }
    }
    expect(await providerTitles(['music', 'movie'], 'q', null, search)).toEqual({ titles: [title('m1')], unanswered: ['MusicBrainz'] })
    expect((await providerTitles(['movie', 'show'], 'q', null, async () => Promise.reject(new Error('down')))).unanswered).toEqual(['TMDB'])
  })
})
