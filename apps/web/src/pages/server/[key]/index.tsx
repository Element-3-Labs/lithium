import { Navigate } from 'react-router'
import { serverPath, useServerKey } from '@/lib/serverPaths'

/** A server's administration opens on its libraries. */
export default function Page() {
  return <Navigate to={serverPath(useServerKey(), '/libraries')} replace />
}
