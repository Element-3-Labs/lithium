import type { Schemas } from '@lithium/api-client'
import { initial } from '@lithium/core'
import { Fragment, type ReactNode } from 'react'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'

const LABELS = { creator: 'Created by', director: 'Directed by', writer: 'Written by' } as const

/** A cast member from a provider (Discover): no page of their own here. */
type Person = { name: string; character: string; photo: string | null }

/** One portrait: the initial under the photo, which hides itself if it can't load. */
function Portrait({ name, character, photo }: { name: string; character?: string | null; photo: ReactNode }) {
  return (
    <>
      <span className="relative grid size-24 place-items-center overflow-hidden rounded-full bg-surface-raised text-2xl font-semibold text-muted-foreground transition-transform group-hover:scale-105">
        {initial(name)}
        {photo}
      </span>
      <span className="flex flex-col">
        <span className="line-clamp-2 text-sm font-medium">{name}</span>
        {character && <span className="line-clamp-2 text-xs text-muted-foreground">{character}</span>}
      </span>
    </>
  )
}

/**
 * Actors as a scrolling row of portraits, then who directed, wrote or created it. Library
 * `credits` link to their people on `server`; Discover's `people` show the same way, unlinked.
 */
export default function CastRow({ credits = [], server = '', people = [] }: { credits?: Schemas['CreditEntry'][]; server?: string; people?: Person[] }) {
  const actors = credits.filter((c) => c.role === 'actor')
  const crew = (['creator', 'director', 'writer'] as const)
    .map((role) => ({ label: LABELS[role], people: credits.filter((c) => c.role === role) }))
    .filter((group) => group.people.length)
  if (!credits.length && !people.length) return null

  return (
    <section aria-labelledby="cast" className="flex flex-col gap-6">
      <h2 id="cast" className="text-2xl font-semibold tracking-tight">
        Cast &amp; crew
      </h2>
      {crew.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {crew.map((group) => (
            <div key={group.label} className="flex gap-2">
              <dt className="text-muted-foreground">{group.label}</dt>
              <dd>
                {group.people.map((person, i) => (
                  <Fragment key={person.person_id}>
                    <Link to={`/people/${encodeURIComponent(server)}/${person.person_id}`} className="hover:underline">
                      {person.name}
                    </Link>
                    {i < group.people.length - 1 && ', '}
                  </Fragment>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {people.length > 0 && (
        <ul className="bleed flex gap-4 overflow-x-auto pt-2 pb-3">
          {people.map((person) => (
            <li key={`${person.name}-${person.character}`} className="group flex w-32 flex-none flex-col items-center gap-3 p-2 text-center">
              <Portrait
                name={person.name}
                character={person.character}
                photo={
                  person.photo && (
                    <img src={person.photo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} className="absolute inset-0 size-full object-cover" />
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
      {actors.length > 0 && (
        <ul className="bleed flex gap-4 overflow-x-auto pt-2 pb-3">
          {actors.map((actor) => (
            <li key={`${actor.person_id}-${actor.character}`} className="w-32 flex-none">
              <Link to={`/people/${encodeURIComponent(server)}/${actor.person_id}`} className="group flex flex-col items-center gap-3 rounded-lg p-2 text-center">
                <Portrait
                  name={actor.name}
                  character={actor.character}
                  photo={actor.photo_url && <ServerImg server={server} src={`${actor.photo_url}?width=160`} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />}
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
