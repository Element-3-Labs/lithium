import type { Schemas } from '@lithium/api-client'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import FocusBackdrop from '@/components/FocusBackdrop'
import { type ApiError, initial, plural, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { ItemMenuButton } from '@/components/ItemMenu'
import PosterTile from '@/components/PosterTile'
import { linkActions } from '@/components/ShareLinkDialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useTitle } from '@/lib/head'
import { ServerImg } from '@/lib/image'
import { api } from '@/lib/servers'

const roleLabel = (role: Schemas['PersonRole']) =>
  role.role === 'actor' ? (role.character ? `as ${role.character}` : 'Actor') : { director: 'Director', writer: 'Writer', creator: 'Creator' }[role.role]

export default function Page() {
  const params = useParams()
  const id = params.id
  const server = decodeURIComponent(params.server ?? '')
  const [person, setPerson] = useState<Schemas['Person'] | null>(null)
  const [notFound, setNotFound] = useState(false)
  const { featured, featuredServer, feature } = useFocusArtwork()
  useTitle(`${person?.name ?? 'Person'} · Lithium`)

  const credits = person?.credits ?? []
  const groups = [
    { title: 'Movies', credits: credits.filter((c) => c.item.kind === 'movie') },
    { title: 'Shows', credits: credits.filter((c) => c.item.kind === 'show') },
  ].filter((g) => g.credits.length)

  useEffect(() => {
    setNotFound(false)
    void unwrap(api(server).GET('/api/v1/people/{id}', { params: { path: { id: Number(id) } } })).then(setPerson, (e: ApiError) => {
      if (e.status === 404) setNotFound(true)
      else throw e
    })
  }, [server, id])

  if (notFound)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">Nobody to show here</h1>
        <p className="mt-2 text-muted-foreground">This person isn’t in anything you can watch on this server.</p>
      </div>
    )

  if (!person)
    return (
      // Laid out as the person's header will be (on phones, the name under the photo).
      <header className="flex flex-wrap items-center gap-8" aria-busy="true" aria-label="Loading">
        <Skeleton className="size-40 rounded-full" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-64 md:h-12 md:w-80" />
          <Skeleton className="h-4 w-40" />
        </div>
      </header>
    )

  const links = linkActions(server, `/people/${encodeURIComponent(server)}/${id}`, person.name, false)
  return (
    <article className="flex flex-col gap-12">
      <FocusBackdrop item={featured} server={featuredServer} />
      <header className="flex flex-wrap items-center gap-8">
        <span className="relative grid size-40 flex-none place-items-center overflow-hidden rounded-full bg-surface-raised text-5xl font-semibold text-muted-foreground shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]">
          {initial(person.name)}
          {person.photo_url && <ServerImg server={server} src={person.photo_url} width={160} alt={person.name} className="absolute inset-0 size-full object-cover" />}
        </span>
        <div>
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">{person.name}</h1>
          <p className="mt-3 text-muted-foreground">In {plural(person.credits.length, 'title')} on this server</p>
        </div>
        {links.length > 0 && <ItemMenuButton size="lg" label="More actions" actions={links} />}
      </header>

      {groups.map((group) => (
        <section key={group.title} aria-labelledby={`group-${group.title}`}>
          <h2 id={`group-${group.title}`} className="mb-6 text-2xl font-semibold tracking-tight">
            {group.title}
          </h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
            {group.credits.map((credit) => (
              <div key={credit.item.id} className="flex flex-col gap-1">
                <PosterTile item={credit.item} server={server} onFeature={feature} />
                <p className="truncate text-sm text-muted-foreground">{credit.roles.map(roleLabel).join(' · ')}</p>
              </div>
            ))}
          </div>
        </section>
      ))}
    </article>
  )
}
