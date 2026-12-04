import { describe, expect, it } from 'vitest'
import { interpret } from '../src/voice'

describe('voice commands', () => {
  it.each([
    ['Muse', { kind: 'find', text: 'muse' }],
    ['Play Muse', { kind: 'find', text: 'play muse' }],
    ['joue Muse', { kind: 'find', text: 'play muse' }],
    ['Mets la playlist Road trip', { kind: 'find', text: 'play road trip' }],
    ['mélange Daft Punk', { kind: 'find', text: 'shuffle daft punk' }],
    ['play the album Heat please', { kind: 'find', text: 'play heat' }],
    ['ajoute à la suite Starlight', { kind: 'find', text: 'play next starlight' }],
    ['Ouvre la série Severance', { kind: 'find', text: 'open severance' }],
    ['regarde Alien', { kind: 'find', text: 'watch alien' }],
    ["écoute l'album Origin of Symmetry", { kind: 'find', text: 'play origin of symmetry' }],
    ['Pause.', { kind: 'player', command: 'pause' }],
    ['suivant', { kind: 'player', command: 'next' }],
    ['chanson précédente', { kind: 'player', command: 'previous' }],
    ["s'il te plaît reprends", { kind: 'here', action: 'play' }],
    ['play', { kind: 'here', action: 'play' }],
    ['Ajoute à la file', { kind: 'here', action: 'queue' }],
    ['depuis le début', { kind: 'here', action: 'start' }],
    ['marque comme vu', { kind: 'here', action: 'watched' }],
    ["J'aime", { kind: 'here', action: 'favorite' }],
    ['plus tard', { kind: 'here', action: 'later' }],
    ['télécharge', { kind: 'here', action: 'download' }],
    ['stop', { kind: 'player', command: 'stop' }],
    ['Mélange', { kind: 'here', action: 'shuffle' }],
  ])('%s', (said, expected) => {
    expect(interpret(said)).toEqual(expected)
  })
})
