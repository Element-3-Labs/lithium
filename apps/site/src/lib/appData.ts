/** Lithium as a schema.org SoftwareApplication, for search results (home, Download, alternatives). */
export const appData = (o: { url: string; description: string; image: string; site: URL | string; version?: string }) => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Lithium',
  url: o.url,
  description: o.description,
  applicationCategory: 'MultimediaApplication',
  operatingSystem: 'macOS, Windows, Linux, Android, Android TV, Fire TV, tvOS, Tizen, webOS, Xbox',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  license: 'https://www.apache.org/licenses/LICENSE-2.0',
  image: o.image,
  downloadUrl: new URL('/download/', o.site).href,
  ...(o.version && { softwareVersion: o.version }),
})
