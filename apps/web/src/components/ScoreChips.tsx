import type { Schemas } from '@lithium/api-client'
import { formatScore } from '@lithium/core'

/** Scores as labelled chips: "IMDb 8.7", "Rotten Tomatoes 88%". */
export default function ScoreChips({ scores }: { scores: Schemas['Score'][] }) {
  const chips = scores.map((score) => ({ ...formatScore(score), votes: score.votes }))
  if (!chips.length) return null
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Scores">
      {chips.map((chip) => (
        <li key={chip.source} className="flex items-baseline gap-1.5 rounded-full bg-surface-raised/80 px-3 py-1 text-sm" title={chip.votes ? `${chip.votes.toLocaleString('en-US')} votes` : undefined}>
          <span className="text-muted-foreground">{chip.source}</span>
          <span className="font-semibold tabular-nums">{chip.value}</span>
        </li>
      ))}
    </ul>
  )
}
