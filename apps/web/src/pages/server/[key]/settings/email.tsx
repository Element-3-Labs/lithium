import { Navigate } from 'react-router'

/** The server's email moved into its Notifications page. */
export default function Page() {
  return <Navigate to="../notifications" relative="path" replace />
}
