import { Platform, Settings } from 'react-native'

/**
 * Servers and tokens for the simulator tests, read from the app's defaults on a first start
 * (`xcrun simctl spawn <udid> defaults write computer.lithium.client lithiumTestServer …`, and
 * `lithiumTestServer2`/`lithiumTestToken2` for a second one): the remote can't type, and XCUITest
 * isn't always there to type for it. Nothing on a real Apple TV can set these, and saved servers
 * always win.
 */
export function testSignIn(): { server: string; token: string | null }[] {
  if (Platform.OS !== 'ios') return []
  return ['', '2'].flatMap((n) => {
    const server = Settings.get(`lithiumTestServer${n}`)
    const token = Settings.get(`lithiumTestToken${n}`)
    return typeof server === 'string' && server ? [{ server, token: typeof token === 'string' && token ? token : null }] : []
  })
}
