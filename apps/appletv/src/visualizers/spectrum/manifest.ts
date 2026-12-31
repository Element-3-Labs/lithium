import { Zap } from 'lucide-react-native'
import type { Manifest, Option } from '../sdk'

/** The line crackles like a current. */
export const GLOW: Option = { label: 'Glow', icon: Zap, key: 'cover-glow', on: true }

export default { id: 'spectrum', label: 'Audio spectrum', options: [GLOW] } satisfies Manifest
