import { Navigate } from 'react-router'

/** The voice key moved to Devices. */
export default function Page() {
  return <Navigate to="/settings/devices" replace />
}
