import type { Visualizer } from '../sdk'
import { Membrane } from './Membrane'

/** The covers, as the player draws them by itself. */
export default { Frame: Membrane } satisfies Visualizer
