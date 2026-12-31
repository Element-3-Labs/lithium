import { AudioLines } from 'lucide-react-native'
import type { Manifest, Option } from '../sdk'

/** The drums throw the logo at the walls. */
export const REACT: Option = { label: 'React to the music', icon: AudioLines, key: 'logo-reacts', on: true, needsSound: true }

/** Its id is from when it moved as a DVD player's: devices keep it. */
export default { id: 'dvd', label: 'Caged logo', options: [REACT] } satisfies Manifest
