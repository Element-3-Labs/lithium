import { useEffect, useState } from 'react'
import { Image, type ImageStyle, type StyleProp } from 'react-native'
import { absolute } from '@/lib/address'
import { useSession } from '@/lib/session'

/**
 * An image from the server. Browsers can't add the token to <img>, so it's fetched with it and
 * shown from a blob URL (the token never goes into a URL).
 */
export function AuthImage({ path, style }: { path: string; style: StyleProp<ImageStyle> }) {
  const { server, token } = useSession()
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!server) return
    let blobUrl: string | null = null
    let cancelled = false
    fetch(absolute(server, path), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return
        blobUrl = URL.createObjectURL(blob)
        setUrl(blobUrl)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }, [server, token, path])
  return url ? <Image source={{ uri: url }} style={style} resizeMode="cover" /> : null
}
