import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

const diagram = z.enum(['AiMatch', 'DiscoverRows', 'VoiceCommand', 'CalendarWeek', 'Crossfade', 'EpisodeMonitor', 'GenreEq', 'PlaybackDecision', 'QualityLadder', 'UpNext', 'WatchWhileDownloading'])

const features = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/features' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    lead: z.string(),
    order: z.number(),
    sections: z.array(z.object({ heading: z.string(), body: z.string(), points: z.array(z.string()).default([]), shot: z.string().optional(), diagram: diagram.optional(), alt: z.string().default('') })),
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

export const collections = { features, legal, media }
