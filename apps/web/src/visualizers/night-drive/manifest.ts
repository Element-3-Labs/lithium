import { canDraw } from './canDraw'
import type { BuiltInManifest } from '../builtin'

export default { id: 'drive', label: 'Night drive', order: 50, canDraw, load: () => import('./view') } satisfies BuiltInManifest
