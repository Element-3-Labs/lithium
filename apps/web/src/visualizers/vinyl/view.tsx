import './style.css'
import type { Visualizer } from '../sdk'
import Vinyl, { VinylLabel } from './Vinyl'

export default { Scene: Vinyl, Cover: VinylLabel } satisfies Visualizer
