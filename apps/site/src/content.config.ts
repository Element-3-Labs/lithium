import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { readFile } from 'node:fs/promises'
import { projectIds } from './data/builtOn'
import { releases } from './lib/changelog'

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


/** The releases of the root CHANGELOG.md, rendered as markdown, in file order (newest first). */
const changelogFile = new URL('../../../CHANGELOG.md', import.meta.url)
const changelog = defineCollection({
  loader: {
    name: 'changelog',
    load: async ({ store, renderMarkdown, watcher }) => {
      const load = async () => {
        store.clear()
        for (const [order, r] of releases(await readFile(changelogFile, 'utf8')).entries()) {
          store.set({ id: r.version, data: { version: r.version, date: r.date, order }, body: r.body, rendered: await renderMarkdown(r.body) })
        }
      }
      await load()
      // In dev, an edit to the file shows without a restart.
      watcher?.add(changelogFile.pathname)
      watcher?.on('change', (path) => path === changelogFile.pathname && void load())
    },
  },
  schema: z.object({ version: z.string(), date: z.string(), order: z.number() }),
})

/** A page of the Media or Devices menus: sections with a screenshot (in a device's frame if `frame`), a diagram, or neither. */
const topic = (folder: string) => defineCollection({
  loader: glob({ pattern: '*.yaml', base: `./src/content/${folder}` }),
  schema: z.object({
    title: z.string(),
    /** The browser tab's and search result's title, when `title` alone says too little. */
    seoTitle: z.string().optional(),
    description: z.string(),
    lead: z.string(),
    order: z.number(),
    builtOn,
    sections: z.array(z.object({
      heading: z.string(),
      body: z.string(),
      points: z.array(z.string()).default([]),
      shot: z.string().optional(),
      frame: z.enum(['phone', 'tablet']).optional(),
      diagram: diagram.optional(),
      alt: z.string().default(''),
    })),
  }),
})

const media = topic('media')
const devices = topic('devices')

/** Documentation pages; `group` sets their place in the sidebar, `order` within it. */
const docs = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/docs' }),
  schema: z.object({ title: z.string(), description: z.string(), group: z.enum(['Get started', 'The big picture', 'Watching', 'Getting new media', 'Looking after the library', 'Run it', 'Build on it']), order: z.number(), builtOn }),
})

export const collections = { features, legal, media, devices, docs, changelog }
