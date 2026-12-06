import { languageName, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { toggleLanguage } from '@/lib/languageChoice'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

/** The languages a person sees in a streaming library: one toggle per language it offers. */
export default function LibraryLanguages({ server, id, offered, onChange }: { server: string; id: number; offered: string[]; onChange: () => void }) {
  const [chosen, setChosen] = useState<string[] | null>(null)
  const several = offered.length > 1
  useEffect(() => {
    if (!several) return
    void unwrap(api(server).GET('/api/v1/libraries/{id}/languages', { params: { path: { id } } })).then(
      (languages) => setChosen(languages.chosen),
      () => setChosen(null),
    )
  }, [server, id, several])
  if (!several || !chosen) return null

  async function toggle(code: string) {
    if (!chosen) return
    const next = toggleLanguage(offered, chosen, code, !chosen.includes(code))
    // At least one: with none, there would be nothing to see.
    if (!next.length) return
    try {
      const saved = await unwrap(api(server).PUT('/api/v1/libraries/{id}/languages', { params: { path: { id } }, body: { languages: next } }))
      setChosen(saved.chosen)
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div role="group" aria-label="Languages" className="flex gap-2">
      {offered.map((code) => {
        const on = chosen.includes(code)
        return (
          <Button
            key={code}
            variant="secondary"
            size="lg"
            aria-pressed={on}
            disabled={on && chosen.length === 1}
            title={on && chosen.length === 1 ? 'At least one language stays chosen' : undefined}
            className={cn('h-11 text-sm', on && 'bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-100')}
            onClick={() => void toggle(code)}
          >
            {languageName(code) ?? code}
          </Button>
        )
      })}
    </div>
  )
}
