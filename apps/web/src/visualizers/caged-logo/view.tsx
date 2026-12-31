import './style.css'
import type { Visualizer } from '../sdk'
import { CagedMark, Smoke } from './CagedLogo'

export default { Cover: CagedMark, Backdrop: Smoke, ignoresCovers: true } satisfies Visualizer
