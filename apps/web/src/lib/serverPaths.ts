import { useParams } from 'react-router'

/** `/server/<key>/users`: a page of server `key`'s administration. */
export const serverPath = (key: string, path = '') => `/server/${encodeURIComponent(key)}${path}`

/** The server whose administration is shown (pages under `pages/server/[key]/`). */
export function useServerKey(): string {
  return decodeURIComponent(useParams().key ?? '')
}
