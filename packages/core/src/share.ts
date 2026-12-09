/** Sharing Lithium: each network's own share page, as a plain link (no scripts or trackers from them). */

/** Lithium's website: what the app shares. */
export const SHARE_URL = 'https://lithium.stream/'
export const SHARE_TEXT = 'Lithium: a free media platform you run yourself, in place of Plex, Sonarr and Radarr.'

export type ShareLink = { id: string; label: string; href: string }

/** The share page of each network for `url`, with `text` where it takes one. */
export function shareLinks(url: string, text: string): ShareLink[] {
  const u = encodeURIComponent(url)
  const t = encodeURIComponent(text)
  const both = encodeURIComponent(`${text} ${url}`)
  return [
    { id: 'x', label: 'X', href: `https://x.com/intent/post?text=${t}&url=${u}` },
    { id: 'facebook', label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { id: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { id: 'reddit', label: 'Reddit', href: `https://www.reddit.com/submit?url=${u}&title=${t}` },
    { id: 'bluesky', label: 'Bluesky', href: `https://bsky.app/intent/compose?text=${both}` },
    { id: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${both}` },
    { id: 'telegram', label: 'Telegram', href: `https://t.me/share/url?url=${u}&text=${t}` },
    { id: 'email', label: 'Email', href: `mailto:?subject=${encodeURIComponent('Lithium')}&body=${both}` },
  ]
}
