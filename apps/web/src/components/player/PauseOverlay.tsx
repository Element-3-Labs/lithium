/** Paused with the controls hidden: the picture dims behind the title and its overview. */
export default function PauseOverlay({ title, subtitle, overview }: { title: string; subtitle?: string; overview?: string | null }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-end bg-black/60 px-16 pb-20" aria-live="polite">
      <div className="flex max-w-3xl flex-col gap-3">
        <p className="text-sm font-medium tracking-wide text-white/60 uppercase">Paused</p>
        <h2 className="text-4xl font-semibold tracking-tight text-balance">{title}</h2>
        {subtitle && <p className="text-lg text-white/80">{subtitle}</p>}
        {overview && <p className="line-clamp-4 text-lg leading-relaxed text-white/75">{overview}</p>}
      </div>
    </div>
  )
}
