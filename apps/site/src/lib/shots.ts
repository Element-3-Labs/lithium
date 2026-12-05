import type { ImageMetadata } from 'astro'

// Captures of the real app, written by scripts/screenshots.mjs.
const files = import.meta.glob<{ default: ImageMetadata }>('../assets/screenshots/*.jpg', { eager: true })

export const shot = (name: string): ImageMetadata | undefined => files[`../assets/screenshots/${name}.jpg`]?.default
