import { AudioLines } from 'lucide-react-native'
import type { Manifest, Option } from '../sdk'

/** They move with the bass. */
export const REACT: Option = { label: 'React to the music', icon: AudioLines, key: 'membrane', on: false, needsSound: true }

export default { id: 'covers', label: 'Covers', options: [REACT] } satisfies Manifest
