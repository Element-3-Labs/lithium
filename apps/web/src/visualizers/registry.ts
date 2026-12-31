import { useEffect, useState } from 'react'
import type { BuiltIn, BuiltInManifest } from './builtin'
import caged from './caged-logo/view'
import covers from './covers/view'

/** Every folder here with a `manifest.ts`: a new one needs nothing else. */
const manifests = Object.values(import.meta.glob<BuiltInManifest>('./*/manifest.ts', { eager: true, import: 'default' })).sort((a, b) => a.order - b.order)
/** What shows by default, while another loads, and where another says nothing of the cover's square. */
export const BASE = manifests.find(({ id }) => id === 'covers')!
/** In place of a cover that a song doesn't have. */
export const MISSING = manifests.find(({ id }) => id === 'dvd')!

const views = new Map<string, BuiltIn>([[BASE.id, covers], [MISSING.id, caged]])
/** Those that said they could be drawn, and failed: not again until the page reloads. */
const broken = new Set<string>()
export const giveUp = (id: string) => void broken.add(id)

/** Those this device can draw. */
export const visualizers = () => manifests.filter(({ id, canDraw }) => !broken.has(id) && (canDraw?.() ?? true))
/** The one kept on this device; the default for none, one this version doesn't know, or one it can't draw. */
export const visualizerOf = (id: string | null) => visualizers().find((one) => one.id === id) ?? BASE

export const viewOf = (id: string): BuiltIn | undefined => views.get(id)
/** What `manifest` draws, once it's loaded. */
export function useView({ id, load }: BuiltInManifest): BuiltIn | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (views.has(id)) return
    let live = true
    // Not loaded (the server away): the covers show, and it's tried again the next time it's chosen.
    load().then((loaded) => (views.set(id, loaded.default), live && redraw((n) => n + 1)), () => {})
    return () => void (live = false)
  }, [id, load])
  return views.get(id)
}
