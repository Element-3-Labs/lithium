// Store links: fill `href` when an app is published. An empty href shows "Coming soon".
export type Download = { name: string; kind: 'desktop' | 'tv' | 'server'; note: string; href: string; store: string }

export const downloads: Download[] = [
  { name: 'macOS', kind: 'desktop', note: 'Runs a server on your Mac, or connects to one.', href: '', store: 'Download for macOS' },
  { name: 'Windows', kind: 'desktop', note: 'Runs a server on your PC, or connects to one.', href: '', store: 'Download for Windows' },
  { name: 'Linux', kind: 'desktop', note: 'AppImage and .deb. Runs a server, or connects to one.', href: '', store: 'Download for Linux' },
  { name: 'Android TV & Google TV', kind: 'tv', note: 'For Android TV, Google TV and NVIDIA Shield.', href: '', store: 'Get it on Google Play' },
  { name: 'Fire TV', kind: 'tv', note: 'For Fire TV sticks and Fire TV televisions.', href: '', store: 'Get it on Amazon Appstore' },
  { name: 'Apple TV', kind: 'tv', note: 'For Apple TV HD and 4K.', href: '', store: 'Download on the App Store' },
  { name: 'Samsung TV', kind: 'tv', note: 'For Samsung Smart TVs (Tizen).', href: '', store: 'Get it on Samsung Apps' },
  { name: 'LG TV', kind: 'tv', note: 'For LG Smart TVs (webOS).', href: '', store: 'Get it on LG Content Store' },
  { name: 'Xbox', kind: 'tv', note: 'For Xbox Series X|S and Xbox One.', href: '', store: 'Get it from Microsoft' },
  { name: 'Server', kind: 'server', note: 'One binary or a Docker image, for a NAS, a home server or a VPS.', href: '', store: 'Get the server' },
]
