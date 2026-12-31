import type { Manifest } from '../sdk'

export default { id: 'vinyl', label: 'Vinyl', order: 70, load: () => import('./view') } satisfies Manifest
