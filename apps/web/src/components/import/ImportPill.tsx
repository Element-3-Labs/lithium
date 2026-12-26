import { CircleAlert, Upload } from 'lucide-react'
import { mediaImports, openImport, progress } from '@/lib/mediaImport'

/** Among the job pills: the uploads going on with the dialog closed, or what one needs. It opens the dialog. */
export default function ImportPill({ server }: { server: string }) {
  const list = mediaImports.use().filter((i) => i.server === server)
  if (!list.length) return null
  const asks = list.filter((i) => !i.described)
  const failed = list.some((i) => i.error)
  const uploading = list.some((i) => i.state === 'uploading' && !i.error)
  const percent = `${Math.floor(progress(list) * 100)} %`
  const text = failed ? 'An import needs you' : uploading ? `Uploading ${percent}` : asks.length ? 'Uploaded: say what it is' : 'Adding to the library'
  const Icon = failed ? CircleAlert : Upload
  const className = 'pointer-events-auto flex max-w-[min(90vw,22rem)] items-center gap-2 rounded-full bg-surface-raised/90 py-1 pr-3 pl-2 text-xs shadow-md ring-1 ring-border backdrop-blur'
  const inside = (
    <>
      <Icon className={failed ? 'size-3.5 flex-none text-danger' : 'size-3.5 flex-none text-primary'} aria-hidden />
      <span className="min-w-0 truncate font-medium tabular-nums">{text}</span>
    </>
  )
  // Nothing left to say: it only tells how far it is.
  if (!asks.length) return <span className={className}>{inside}</span>
  return (
    <button type="button" className={`${className} transition-colors hover:bg-surface-raised`} onClick={() => openImport(server)}>
      {inside}
    </button>
  )
}
