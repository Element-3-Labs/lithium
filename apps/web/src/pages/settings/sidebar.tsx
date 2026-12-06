import { Navigate } from 'react-router'

/** The sidebar's settings moved to Appearance. */
export default function Page() {
  return <Navigate to="/settings/appearance" replace />
}
