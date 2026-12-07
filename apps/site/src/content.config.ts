import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { projectIds } from './data/builtOn'

/** The open-source projects behind a page (src/data/builtOn.ts): an unknown one fails the build. */
const builtOn = z.array(z.enum(projectIds)).default([])

const diagram = z.enum(['AiMatch', 'DiscoverRows', 'VoiceCommand', 'CalendarWeek', 'Crossfade', 'EpisodeMonitor', 'GenreEq', 'PlaybackDecision', 'QualityLadder', 'UpNext', 'WatchWhileDownloading', 'AgentDrive', 'TokenScopes', 'ImportSuggest', 'GrabResult', 'FileDestinations', 'CastTargets', 'StreamOnly', 'RemoteControl', 'NotifyChannels', 'ScoreSources', 'RaycastCommands', 'ServerHealth', 'ServerSettings', 'FriendsReach'])

const features = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/features' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    lead: z.string(),
    order: z.number(),
    builtOn,
    sections: z.array(z.object({ heading: z.string(), body: z.string(), points: z.array(z.string()).default([]), shot: z.string().optional(), diagram: diagram.optional(), alt: z.string().default(''), soon: z.boolean().default(false) })),
  }),
})

const legal = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/legal' }),
  schema: z.object({ title: z.string(), description: z.string(), updated: z.coerce.date() }),
})


const media = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/media' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    lead: z.string(),
    order: z.number(),
    builtOn,
    sections: z.array(z.object({
      heading: z.string(),
      body: z.string(),
      points: z.array(z.string()).default([]),
      shot: z.string().optional(),
      diagram: diagram.optional(),
      alt: z.string().default(''),
    })),
  }),
})

/** Documentation pages; `group` sets their place in the sidebar, `order` within it. */
const docs = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/docs' }),
  schema: z.object({ title: z.string(), description: z.string(), group: z.enum(['Get started', 'The big picture', 'Watching', 'Getting new media', 'Looking after the library', 'Run it', 'Build on it']), order: z.number(), builtOn }),
})

export const collections = { features, legal, media, docs }
