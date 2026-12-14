import { describe, expect, it } from 'vitest'
import { playMenu } from '../src/playMenu'

const go = () => {}
const labels = (m: Parameters<typeof playMenu>[0]) => playMenu(m).map((a) => a.label)

describe('playMenu', () => {
  it('a movie in progress: from the start, play with, play on, the trailer', () => {
    expect(labels({ fromStart: go, copies: [], playWith: go, playOn: go, trailer: go })).toEqual([
      'From the start',
      'Play with…',
      'Play on…',
      'Watch trailer',
    ])
  })

  it('a show: the episode choices', () => {
    expect(labels({ firstEpisode: go, randomEpisode: go, copies: [] })).toEqual(['From the first episode', 'A random episode'])
  })

  it('copies only when there is a choice; the default marked, an unreachable one greyed out', () => {
    expect(labels({ copies: [{ label: 'Home · 1080p', best: true, reachable: true, play: go }] })).toEqual([])
    // A linked server's only copy still says where it plays from.
    expect(labels({ copies: [{ label: 'Den · 4K', best: true, reachable: true, linked: true, play: go }] })).toEqual(['Play from Den · 4K (default)'])
    const menu = playMenu({
      copies: [
        { label: 'Home · 1080p', best: true, reachable: true, play: go },
        { label: 'Den · 4K', best: false, reachable: false, play: go },
      ],
    })
    expect(menu.map((a) => a.label)).toEqual(['Play from Home · 1080p (default)', 'Play from Den · 4K (not reachable now)'])
    expect(menu.map((a) => !!a.disabled)).toEqual([false, true])
  })

  it('a title kept on this device can play from the server instead', () => {
    expect(labels({ copies: [], fromServer: go })).toEqual(['Play from the server, not this device'])
  })

  it('each group starts a section', () => {
    expect(playMenu({ fromStart: go, copies: [], playWith: go, playOn: go }).map((a) => !!a.group)).toEqual([true, true, true])
  })
})
