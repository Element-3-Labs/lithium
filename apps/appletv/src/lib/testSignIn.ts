import { Platform, Settings } from 'react-native'

/**
 * A server and token for the simulator tests, read from the app's defaults on a first start
 * (`xcrun simctl spawn <udid> defaults write computer.lithium.client lithiumTestServer …`): the
 * remote can't type, and XCUITest isn't always there to type for it. Nothing on a real Apple TV can
 * set these, and a saved server always wins: they seed the first server.
 */
export function testSignIn(): { server: string; token: string | null } | null {
  if (Platform.OS !== 'ios') return null
  const server = Settings.get('lithiumTestServer')
  const token = Settings.get('lithiumTestToken')
  return typeof server === 'string' && server ? { server, token: typeof token === 'string' && token ? token : null } : null
}
