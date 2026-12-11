import { Redirect } from 'expo-router'

/**
 * A path the app doesn't have (an agent's or a phone's "navigate", an old link) opens Home: Expo's own
 * "Unmatched Route" page is outside the shell, so it would leave the TV without its connection to the server.
 */
export default function NotFound() {
  return <Redirect href="/" />
}
