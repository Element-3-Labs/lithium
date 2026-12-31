import { canDraw } from './canDraw'
import type { Manifest } from '../sdk'

export default { id: 'waves', label: 'Waves', order: 60, canDraw, load: () => import('./view') } satisfies Manifest
