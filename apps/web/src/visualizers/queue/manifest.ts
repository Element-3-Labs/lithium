import type { BuiltInManifest } from '../builtin'

export default { id: 'queue', label: 'Queue', order: 30, load: () => import('./view') } satisfies BuiltInManifest
