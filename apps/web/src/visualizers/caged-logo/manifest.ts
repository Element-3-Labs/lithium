import { AudioLines } from 'lucide-react'
import type { Manifest, Option } from '../sdk'

/** The drums throw the logo at the walls. */
export const REACT: Option = { id: 'membrane', label: 'React to the music', icon: AudioLines, key: 'lithium-logo-reacts', on: true, needsSound: true }

/** Its id is from when it moved as a DVD player's: devices keep it. */
export default { id: 'dvd', label: 'Caged logo', order: 20, options: [REACT], load: () => import('./view') } satisfies Manifest
