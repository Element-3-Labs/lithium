import type { Schemas } from '@lithium/api-client'
import { formatScore } from '@lithium/core'
import ScoreIcon from '@/components/ScoreIcon'
import { scoreIcons } from '@/lib/ratingPrefs'

/** Scores as chips: a source's mark (or its name, by this device's choice) and the score. */
export default function ScoreChips({ scores }: { scores: Schemas['Score'][] }) {
  const icons = scoreIcons.use()
  if (!scores.length) return null
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Scores">
      {scores.map((score) => {
        const chip = formatScore(score)
        const icon = icons ? <ScoreIcon source={score.source} value={score.value} /> : null
        const title = [chip.source, score.votes && `${score.votes.toLocaleString('en-US')} votes`].filter(Boolean).join(' · ')
        return (
          <li key={score.source} className="flex items-center gap-1.5 rounded-full bg-surface-raised/80 px-3 py-1 text-sm" title={title}>
            {icon}
            <span className={icon ? 'sr-only' : 'text-muted-foreground'}>{chip.source}</span>
            <span className="font-semibold tabular-nums">{chip.value}</span>
          </li>
        )
      })}
    </ul>
  )
}
