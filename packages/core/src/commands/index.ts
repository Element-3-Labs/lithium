import { playbackCommands } from './playback'
import { serverCommands } from './server'
import { libraryCommands } from './titles'
import type { AppPlaying, Command, Ctx } from './types'

export * from './types'
export * from './control'
export { playbackCommands, positionNow } from './playback'
export { LIVE_MS, openAll, serverCommands } from './server'
export { findCommands, libraryCommands, titleCommands, titleRow } from './titles'

/** Everything the catalog offers from anywhere: the player of `ctx.app`, the library, each administered server. */
export function catalog(ctx: Ctx, playing: AppPlaying | null): Command[] {
  return [...playbackCommands(ctx, playing), ...libraryCommands(ctx), ...serverCommands(ctx)]
}
