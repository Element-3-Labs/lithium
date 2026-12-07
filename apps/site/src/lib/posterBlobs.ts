// Shared by the blurred-poster backdrops (SideMedia along the page, HeroMedia behind the hero): the
// hero's credited posters (see /credits/), each with its colour gradient, the film grain and the fade.
import type { ImageMetadata } from 'astro'

const files = import.meta.glob<{ default: ImageMetadata }>('../assets/posters/*.jpg', { eager: true })
// Each poster's top and bottom colours (measured once), for the gradient under it.
const COLORS: Record<string, readonly [string, string]> = {
  'a-trip-to-the-moon': ['#ac6842', '#3a1d12'], 'agent-327-operation-barbershop': ['#49618e', '#1d2a4a'],
  'battleship-potemkin': ['#f5d009', '#252b4d'], 'big-buck-bunny': ['#1197ca', '#0b3a5c'],
  'caminandes-llamigos': ['#c4987b', '#5d4a3a'], charge: ['#3d8193', '#10213c'], 'cosmos-laundromat': ['#46414a', '#59565c'],
  'elephants-dream': ['#62615e', '#2a2116'], nosferatu: ['#323b2f', '#0c150d'], sintel: ['#986f63', '#31251c'],
  spring: ['#5ebfce', '#2e8ea3'], 'sprite-fright': ['#0f5542', '#dd7b71'], 'tears-of-steel': ['#cec6b1', '#35434c'],
  'the-cabinet-of-dr-caligari': ['#712213', '#636761'], 'the-great-train-robbery': ['#4b4b4b', '#818080'], 'wing-it': ['#5b7797', '#c8b8b9'],
}
export const posters = Object.entries(files).map(([path, f]) => {
  const name = path.split('/').pop()!.replace('.jpg', '')
  return { name, image: f.default, colors: COLORS[name] ?? (['#3a3f4a', '#16181d'] as const) }
})
// Film grain: tiled SVG noise, blended over the blob and faded with it by the same mask.
export const grain = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncR type='linear' slope='2.4' intercept='-.7'/><feFuncG type='linear' slope='2.4' intercept='-.7'/><feFuncB type='linear' slope='2.4' intercept='-.7'/></feComponentTransfer></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>")}")`
// The round fade, eased (smoothstep) so the blob melts into the page with no visible rim.
export const FADE = 'radial-gradient(closest-side, rgb(0 0 0 / 1), rgb(0 0 0 / .97) 15%, rgb(0 0 0 / .9) 25%, rgb(0 0 0 / .78) 35%, rgb(0 0 0 / .63) 45%, rgb(0 0 0 / .47) 55%, rgb(0 0 0 / .32) 65%, rgb(0 0 0 / .18) 75%, rgb(0 0 0 / .08) 85%, rgb(0 0 0 / .02) 93%, transparent)'
