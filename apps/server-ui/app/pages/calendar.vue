<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { ChevronLeft, ChevronRight, Film, Plus, Tv } from '@lucide/vue'

useHead({ title: 'Calendar · Lithium' })
const api = useApi()
const route = useRoute()
const view = computed(() => (route.query.view === 'discover' ? 'discover' : 'mine'))
const kind = computed<'movie' | 'show'>(() => (route.query.kind === 'movie' ? 'movie' : 'show'))
const today = isoDay(new Date())
const start = computed(() => (typeof route.query.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(route.query.week) ? weekStart(route.query.week) : weekStart(today)))
const days = computed(() => Array.from({ length: 7 }, (_, n) => addDays(start.value, n)))
const mine = ref<Schemas['CalendarEntry'][] | null>(null)
const discover = ref<Schemas['Upcoming'][] | null>(null)
const error = ref('')
const genre = ref('')
const network = ref('')
const adding = ref<Schemas['Discovered'] | null>(null)
const addingOpen = computed({ get: () => !!adding.value, set: (v) => !v && (adding.value = null) })

const RELEASE: Record<string, string> = { cinema: 'In cinemas', digital: 'Digital release', physical: 'On disc' }
const STATUS: Record<Schemas['CalendarStatus'], { label: string; tone: string }> = {
  upcoming: { label: 'Coming', tone: 'text-muted-foreground' },
  available: { label: 'In your library', tone: 'text-success' },
  downloading: { label: 'Downloading', tone: 'text-info' },
  missing: { label: 'Missing', tone: 'text-warning' },
}

async function load() {
  error.value = ''
  const range = { from: days.value[0]!, to: days.value[6]! }
  try {
    if (view.value === 'mine') {
      mine.value = null
      mine.value = await unwrap(api.GET('/api/v1/calendar', { params: { query: range } }))
    } else {
      discover.value = null
      discover.value = await unwrap(api.GET('/api/v1/calendar/discover', { params: { query: { ...range, kind: kind.value } } }))
    }
  } catch (e) {
    error.value = (e as Error).message
  }
}
watch([view, kind, start], () => {
  genre.value = ''
  network.value = ''
  load()
}, { immediate: true })

const genres = computed(() => [...new Set((discover.value ?? []).flatMap((u) => u.genres))].sort())
const networks = computed(() => [...new Set((discover.value ?? []).map((u) => u.network).filter((n): n is string => !!n))].sort())
const shown = computed(() => (discover.value ?? []).filter((u) => (!genre.value || u.genres.includes(genre.value)) && (!network.value || u.network === network.value)))
const byDay = <T extends { date: string }>(list: T[] | null, day: string) => (list ?? []).filter((e) => e.date === day)

function dayLabel(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}
const weekLabel = computed(() => {
  const format = (day: string) => {
    const [y, m, d] = day.split('-').map(Number)
    return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  }
  return `${format(days.value[0]!)} – ${format(days.value[6]!)}`
})
function to(query: Record<string, string | undefined>) {
  return { query: { ...route.query, ...query } }
}
function add(u: Schemas['Upcoming']) {
  adding.value = { provider_id: u.provider_id, title: u.title, year: Number(u.date.slice(0, 4)), overview: u.overview, poster_url: u.poster_url, wanted_id: u.wanted_id }
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Calendar</h1>
        <p class="mt-2 text-muted-foreground">{{ view === 'mine' ? 'What’s coming for the movies and shows you want.' : 'New movies and episodes coming out, to add to your list.' }}</p>
      </div>
      <nav aria-label="Week" class="flex items-center gap-1">
        <Button as-child variant="ghost" size="icon" aria-label="Previous week"><NuxtLink :to="to({ week: addDays(start, -7) })"><ChevronLeft /></NuxtLink></Button>
        <Button as-child variant="ghost" size="sm" :disabled="start === weekStart(today)"><NuxtLink :to="to({ week: undefined })">This week</NuxtLink></Button>
        <Button as-child variant="ghost" size="icon" aria-label="Next week"><NuxtLink :to="to({ week: addDays(start, 7) })"><ChevronRight /></NuxtLink></Button>
        <span class="ml-2 text-sm text-muted-foreground tabular-nums">{{ weekLabel }}</span>
      </nav>
    </header>

    <div class="flex flex-wrap items-center gap-2">
      <nav aria-label="Calendar" class="flex gap-2">
        <NuxtLink v-for="v in [{ value: 'mine', label: 'Mine' }, { value: 'discover', label: 'Discover' }]" :key="v.value" :to="to({ view: v.value === 'mine' ? undefined : v.value })" class="rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground" :class="{ 'bg-surface-raised text-foreground': view === v.value }" :aria-current="view === v.value ? 'page' : undefined">{{ v.label }}</NuxtLink>
      </nav>
      <template v-if="view === 'discover'">
        <span class="mx-2 h-6 w-px bg-border" aria-hidden="true" />
        <NuxtLink v-for="k in [{ value: 'show', label: 'Shows', icon: Tv }, { value: 'movie', label: 'Movies', icon: Film }]" :key="k.value" :to="to({ kind: k.value })" class="flex items-center gap-2 rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground" :class="{ 'bg-surface-raised text-foreground': kind === k.value }" :aria-current="kind === k.value ? 'page' : undefined"><component :is="k.icon" class="size-4" /> {{ k.label }}</NuxtLink>
        <select v-if="genres.length" v-model="genre" aria-label="Genre" class="h-9 rounded-md border bg-transparent px-3 text-sm">
          <option value="">All genres</option>
          <option v-for="g in genres" :key="g" :value="g">{{ g }}</option>
        </select>
        <select v-if="kind === 'show' && networks.length" v-model="network" aria-label="Network" class="h-9 rounded-md border bg-transparent px-3 text-sm">
          <option value="">All networks</option>
          <option v-for="n in networks" :key="n" :value="n">{{ n }}</option>
        </select>
      </template>
    </div>

    <p v-if="error" class="text-danger" role="alert">{{ error }}</p>
    <div v-else-if="view === 'mine' ? !mine : !discover" class="flex flex-col gap-3" aria-busy="true"><Skeleton v-for="n in 4" :key="n" class="h-20 rounded-xl" /></div>
    <p v-else-if="view === 'mine' && !mine?.length" class="max-w-md text-muted-foreground">Nothing this week. Movies and shows you add to Wanted show up here when they air or come out.</p>

    <div v-else class="flex flex-col gap-8">
      <section v-for="day in view === 'mine' ? days.filter((d) => byDay(mine, d).length) : days" :key="day" :aria-labelledby="`day-${day}`" class="flex flex-col gap-3">
        <h2 :id="`day-${day}`" class="text-lg font-semibold" :class="{ 'text-primary': day === today }">{{ dayLabel(day) }}<span v-if="day === today" class="ml-2 text-sm font-normal">Today</span></h2>
        <template v-if="view === 'mine'">
          <ul class="flex flex-col gap-2">
            <li v-for="e in byDay(mine, day)" :key="`${e.wanted_id}-${e.release}-${e.season}-${e.episode}`">
              <NuxtLink :to="`/wanted/${e.wanted_id}`" class="flex items-center gap-4 rounded-xl bg-surface p-3 pr-5 transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised">
                <img v-if="e.poster_url" :src="providerImage(e.poster_url, 92)" alt="" referrerpolicy="no-referrer" loading="lazy" class="aspect-[2/3] w-10 shrink-0 rounded object-cover" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium">{{ e.title }}</span>
                  <span class="block truncate text-sm text-muted-foreground">{{ e.kind === 'episode' ? `${episodeCode(e.season, e.episode)}${e.episode_title ? ` · ${e.episode_title}` : ''}` : RELEASE[e.release] }}</span>
                </span>
                <span class="shrink-0 text-sm" :class="STATUS[e.status].tone">{{ STATUS[e.status].label }}</span>
              </NuxtLink>
            </li>
          </ul>
        </template>
        <template v-else>
          <p v-if="!byDay(shown, day).length" class="text-sm text-muted-foreground">Nothing.</p>
          <ul v-else class="grid gap-2 lg:grid-cols-2">
            <li v-for="u in byDay(shown, day)" :key="u.provider_id" class="flex items-center gap-4 rounded-xl bg-surface p-3 pr-4">
              <img v-if="u.poster_url" :src="providerImage(u.poster_url, 92)" alt="" referrerpolicy="no-referrer" loading="lazy" class="aspect-[2/3] w-10 shrink-0 rounded object-cover" />
              <span v-else class="grid aspect-[2/3] w-10 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground"><component :is="u.kind === 'movie' ? Film : Tv" class="size-4" /></span>
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium">{{ u.title }}<span v-if="u.premiere" class="ml-2 text-xs font-normal text-primary">Premiere</span></span>
                <span class="block truncate text-sm text-muted-foreground">{{ [u.subtitle, u.network, u.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ') }}</span>
              </span>
              <Button v-if="u.wanted_id" as-child variant="ghost" size="sm"><NuxtLink :to="`/wanted/${u.wanted_id}`">Wanted</NuxtLink></Button>
              <Button v-else variant="secondary" size="sm" :aria-label="`Add ${u.title}`" @click="add(u)"><Plus /> Add</Button>
            </li>
          </ul>
        </template>
      </section>
    </div>

    <WantedAddDialog v-model:open="addingOpen" :kind="kind" :preset="adding" @added="load" />
  </div>
</template>
