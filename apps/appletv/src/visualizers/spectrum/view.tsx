import type { BuiltIn } from '../builtin'
import { SpectrumLine } from './SpectrumLine'

/** The seekbar's line, going on to the screen's edge as the sound's spectrum. */
export default { Line: SpectrumLine, empty: true, layout: 'middle', tinted: true } satisfies BuiltIn
