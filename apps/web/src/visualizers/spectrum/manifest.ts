import { Zap } from 'lucide-react'
import type { BuiltInManifest } from '../builtin'
import type { Option } from '../sdk'

/** The line crackles like a current. */
export const GLOW: Option = { id: 'glow', label: 'Glow', icon: Zap, key: 'lithium-cover-glow', on: true }

export default { id: 'spectrum', label: 'Audio spectrum', order: 40, options: [GLOW], load: () => import('./view') } satisfies BuiltInManifest
