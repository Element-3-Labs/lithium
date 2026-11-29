<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Film, Plus, Search, Tv } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Wanted · Lithium' })
const api = useApi()
const route = useRoute()
const kind = computed<'movie' | 'show'>(() => (route.query.kind === 'show' ? 'show' : 'movie'))
const entries = ref<Schemas['WantedEntry'][] | null>(null)
const adding = ref(false)

async function load() {
  entries.value = await unwrap(api.GET('/api/v1/wanted', { params: { query: { kind: kind.value } } }))
}
watch(kind, () => {
  entries.value = null
  load()
}, { immediate: true })
let timer: ReturnType<typeof setTimeout> | undefined
useEvents((event) => {
  if (event.type !== 'wanted.changed' && !event.type.startsWith('download.')) return
  clearTimeout(timer)
  timer = setTimeout(load, 500)
})

function caption(e: Schemas['WantedEntry']) {
  if (e.kind === 'show' && e.missing) return plural(e.missing, 'episode') + ' missing'
  return WANTED_STATUS[e.status].label
}

async function searchAll() {
  await unwrap(api.POST('/api/v1/wanted/search'))
  toast.success('Looking for everything missing. Downloads appear as they are found.')
}
</script>

<template>
  <div class="flex flex-col gap-10">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Wanted</h1>
        <p class="mt-2 text-muted-foreground">Movies and shows Lithium finds and downloads for you.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button variant="secondary" @click="searchAll"><Search /> Search all missing</Button>
        <Button @click="adding = true"><Plus /> Add {{ kind === 'movie' ? 'a movie' : 'a show' }}</Button>
      </div>
    </header>

    <nav aria-label="Kind" class="flex gap-2">
      <NuxtLink v-for="k in [{ value: 'movie', label: 'Movies', icon: Film }, { value: 'show', label: 'Shows', icon: Tv }]" :key="k.value" :to="{ query: { kind: k.value } }" class="flex items-center gap-2 rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground" :class="{ 'bg-surface-raised text-foreground': kind === k.value }" :aria-current="kind === k.value ? 'page' : undefined">
        <component :is="k.icon" class="size-4" /> {{ k.label }}
      </NuxtLink>
    </nav>

    <div v-if="!entries" class="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-6"><Skeleton v-for="n in 6" :key="n" class="aspect-[2/3] rounded-lg" /></div>
    <div v-else-if="!entries.length" class="flex max-w-md flex-col items-start gap-4">
      <p class="text-muted-foreground">
        {{ kind === 'movie' ? 'No movies wanted yet. Add one, and Lithium searches your indexers and downloads it in the quality you chose.' : 'No shows wanted yet. Add one, and Lithium gets its episodes, including new ones as they air.' }}
      </p>
      <Button variant="secondary" @click="adding = true"><Plus /> Add {{ kind === 'movie' ? 'a movie' : 'a show' }}</Button>
    </div>
    <ul v-else class="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-6 gap-y-8">
      <li v-for="e in entries" :key="e.id">
        <NuxtLink :to="`/wanted/${e.id}`" class="group flex flex-col gap-3 rounded-lg outline-none">
          <div class="relative aspect-[2/3] overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid">
            <img v-if="e.poster_url" :src="providerImage(e.poster_url)" :alt="e.title" referrerpolicy="no-referrer" loading="lazy" class="size-full object-cover" :class="{ 'opacity-60 grayscale-[40%]': e.status === 'missing' }" />
            <div v-else class="grid size-full place-items-center p-4 text-center text-sm text-muted-foreground">{{ e.title }}</div>
          </div>
          <div class="min-w-0 px-0.5">
            <p class="truncate font-medium">{{ e.title }} <span v-if="e.year" class="font-normal text-muted-foreground">{{ e.year }}</span></p>
            <p class="truncate text-sm" :class="e.monitor === 'none' ? 'text-muted-foreground' : WANTED_STATUS[e.status].tone">{{ e.monitor === 'none' && e.status === 'missing' ? 'Not wanted for now' : caption(e) }}</p>
          </div>
        </NuxtLink>
      </li>
    </ul>

    <WantedAddDialog v-model:open="adding" :kind="kind" @added="(e) => navigateTo(`/wanted/${e.id}`)" />
  </div>
</template>
