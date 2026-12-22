import { Button } from '@/components/ui/button'

/** "Skip intro" or "Skip credits", above the controls while playback is inside a marker. */
export default function SkipButton({ label, onSkip }: { label: string; onSkip: () => void }) {
  return (
    <Button data-skip size="lg" variant="secondary" className="absolute right-8 bottom-44 z-20 bg-surface/95 shadow-2xl" onClick={onSkip}>
      {label}
    </Button>
  )
}
