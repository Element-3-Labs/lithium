import { Navigate, useParams } from 'react-router'
import { servers } from '@/lib/servers'

/** Links from before several servers: items of the first server. */
export default function Page() {
  return <Navigate to={`/title/s-${servers.get()[0]?.key ?? ''}-${useParams().id ?? ''}`} replace />
}
