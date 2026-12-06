// Small marks for score sources, drawn for Lithium (not the providers' logos). Decorative: the
// chip that holds one also names its source for screen readers.

/** A rounded tag with a short word, for sources best known by their name. */
function Tag({ text, fill, ink, width }: { text: string; fill: string; ink: string; width: number }) {
  return (
    <svg viewBox={`0 0 ${width} 18`} className="h-[1.125rem] w-auto shrink-0" aria-hidden="true">
      <rect width={width} height="18" rx="4" fill={fill} />
      <text x={width / 2} y="13" textAnchor="middle" fontSize="11" fontWeight="800" fill={ink} fontFamily="inherit">
        {text}
      </text>
    </svg>
  )
}

function Tomato({ fresh }: { fresh: boolean }) {
  return fresh ? (
    <svg viewBox="0 0 20 20" className="size-5 shrink-0" aria-hidden="true">
      <circle cx="10" cy="11.5" r="7.5" fill="#e5392b" />
      <path d="M10 5.2c-1.6-1.9-3.6-2-4.6-1.4 1.3.3 2.2 1 2.6 2-1.6-.2-2.9.3-3.5 1.2 1.8-.4 3.6-.1 5.5.6 1.9-.7 3.7-1 5.5-.6-.6-.9-1.9-1.4-3.5-1.2.4-1 1.3-1.7 2.6-2-1-.6-3-.5-4.6 1.4Z" fill="#3c9a3f" />
      <ellipse cx="7" cy="9.5" rx="1.6" ry="1" fill="#fff" opacity=".35" />
    </svg>
  ) : (
    <svg viewBox="0 0 20 20" className="size-5 shrink-0" aria-hidden="true">
      <path d="M10 2.5l1.6 3.4 3.4-2.1-.6 3.9 3.9.3-2.9 2.6 2.9 2.4-3.9.6.9 3.8-3.6-1.7L10 18l-1.7-2.3-3.6 1.7.9-3.8-3.9-.6 2.9-2.4L1.7 8l3.9-.3L5 3.8l3.4 2.1Z" fill="#6aaa3a" />
    </svg>
  )
}

/** Metacritic's colours for its scores: good, mixed, bad. */
const metaFill = (value: number) => (value > 60 ? '#3fa34d' : value >= 40 ? '#e6b422' : '#d9443a')

/** The mark of a score's source; null for sources without one (the chip keeps their name). */
export default function ScoreIcon({ source, value }: { source: string; value: number }) {
  switch (source) {
    case 'imdb':
      return <Tag text="IMDb" fill="#f5c518" ink="#111" width={36} />
    case 'tmdb':
      return <Tag text="TMDB" fill="#0d9fb3" ink="#fff" width={38} />
    case 'tvmaze':
      return <Tag text="TV" fill="#2c8c83" ink="#fff" width={22} />
    case 'rotten_tomatoes':
      return <Tomato fresh={value >= 60} />
    case 'metacritic':
      return (
        <svg viewBox="0 0 18 18" className="size-[1.125rem] shrink-0" aria-hidden="true">
          <rect width="18" height="18" rx="4" fill={metaFill(value)} />
          <text x="9" y="13" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff" fontFamily="inherit">
            M
          </text>
        </svg>
      )
    default:
      return null
  }
}
