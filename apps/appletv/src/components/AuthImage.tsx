import { Image, type ImageStyle, type StyleProp } from 'react-native'
import { absolute } from '@lithium/core'
import { useSession } from '@/lib/session'

/** An image from the server, which needs the session token. */
export function AuthImage({ path, style }: { path: string; style: StyleProp<ImageStyle> }) {
  const { server, token } = useSession()
  if (!server) return null
  return <Image source={{ uri: absolute(server, path), headers: token ? { Authorization: `Bearer ${token}` } : undefined }} style={style} resizeMode="cover" />
}
