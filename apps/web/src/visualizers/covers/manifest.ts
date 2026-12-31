import { AudioLines } from 'lucide-react'
import type { Manifest, Option } from '../sdk'

/** They move with the bass. */
export const REACT: Option = { id: 'membrane', label: 'React to the music', icon: AudioLines, key: 'lithium-membrane', on: false, needsSound: true }

export default { id: 'covers', label: 'Covers', order: 10, options: [REACT], load: () => import('./view') } satisfies Manifest
