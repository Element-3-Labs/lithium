import type { BuiltIn } from './builtin'
import caged from './caged-logo/manifest'
import cagedView from './caged-logo/view'
import covers from './covers/manifest'
import coversView from './covers/view'
import { optionOf } from './options'
import queue from './queue/manifest'
import queueView from './queue/view'
import type { Manifest } from './sdk'
import spectrum from './spectrum/manifest'
import spectrumView from './spectrum/view'
import vinyl from './vinyl/manifest'
import vinylView from './vinyl/view'

type Entry = Manifest & { view: BuiltIn }
/** What shows by default, and where another says nothing of the cover's square. */
export const BASE: Entry = { ...covers, view: coversView }
/** In place of a cover that a song doesn't have. */
export const MISSING: Entry = { ...caged, view: cagedView }
/** In the menu's order. One more: its folder, and a line here. */
// shortcut: “Night drive” and “Waves” are drawn in 3D by the web view the Apple TV doesn't have; they need native scenes over core's drive.ts and waves.ts.
export const visualizers: Entry[] = [BASE, MISSING, { ...queue, view: queueView }, { ...spectrum, view: spectrumView }, { ...vinyl, view: vinylView }]

/** The one kept on this TV; the default for none, or one this version doesn't know. */
export const visualizerOf = (id: string | null) => visualizers.find((one) => one.id === id) ?? BASE

/** Reads the switches kept, before the player first opens. */
export const loadVisualizerOptions = () => visualizers.forEach(({ options }) => options?.forEach(optionOf))
