// Feature requests and issue reports: what the website's and the app's forms accept (checked again by lithium.stream).
export const PLATFORMS = ['Web browser', 'macOS', 'Windows', 'Linux', 'Android TV / Google TV', 'Fire TV', 'Apple TV', 'Samsung TV', 'LG TV', 'Xbox', 'Server'] as const
export type Platform = (typeof PLATFORMS)[number]
export const TITLE_MAX = 120
export const TEXT_MAX = 4000
export const VERSION_MAX = 40
/** The app's diagnostic report attached to an issue, serialized: lithium.stream refuses more. */
export const DIAGNOSTICS_MAX = 256 * 1024
